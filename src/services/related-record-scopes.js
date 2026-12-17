import { pick } from 'lodash';
import { logger } from 'forest-express';
import Operators from '../utils/operators';
import QueryUtils from '../utils/query';
import QueryOptions from './query-options';

const TO_ONE = ['BelongsTo', 'HasOne'];

/**
 * Empties a to-one related record that its own collection's scope hides, when the server flags
 * that scope as applying to related records. The root record is kept: a scope on accounts
 * restricts which accounts are seen, never which cards exist.
 *
 * Each related collection is checked with one query under its own scope, restricted to the
 * loaded records' primary keys, so values compare as they do when listing that collection.
 * A relation whose check fails is served empty rather than failing the request, which may
 * follow a write that is already saved.
 */
async function redactRelatedRecords(model, records, user, timezone) {
  const associations = Object.values(model.associations)
    .filter((association) => TO_ONE.includes(association.associationType));

  await Promise.all(associations.map(async ({ as, target }) => {
    const loaded = records.filter((record) => record?.[as]);
    if (!loaded.length) return;

    const primaryKeys = Object.keys(target.primaryKeys);
    const keyOf = (record) => JSON.stringify(primaryKeys.map((key) => record[key]));
    let visibleKeys;

    try {
      // Not flagged, or without a primary key to match the loaded records: served as stored.
      const scope = await QueryOptions.getRelatedScope(target, user, timezone);
      if (!scope) return;

      const operators = Operators.getInstance({ Sequelize: target.sequelize.constructor });
      // Built from the raw key values, so composite keys need no packing into strings.
      const idsWhere = primaryKeys.length === 1
        ? { [primaryKeys[0]]: [...new Set(loaded.map((record) => record[as][primaryKeys[0]]))] }
        : { [operators.OR]: loaded.map((record) => pick(record[as], primaryKeys)) };

      const visible = await target.unscoped().findAll({
        where: QueryUtils.mergeWhere(operators, idsWhere, scope.where),
        ...(scope.include && { include: scope.include }),
        attributes: primaryKeys,
      });
      visibleKeys = new Set(visible.map(keyOf));
    } catch (error) {
      logger.warn(
        `Related ${target.name} records served empty, their scope could not be checked: ${error.message}`,
      );
      visibleKeys = new Set();
    }

    loaded
      .filter((record) => !visibleKeys.has(keyOf(record[as])))
      .forEach((record) => {
        record[as] = null;
        if (record.dataValues) record.dataValues[as] = null;
      });
  }));

  return records;
}

/**
 * Empties a BelongsTo foreign key the request names in its fields when the related record it
 * points to is outside its collection's scope, flagged as applying to related records, so the key
 * reads as the relation is served. A key that is part of the primary key is kept. Each relation is
 * checked with one query under its scope, restricted to the keys of the loaded records.
 * @param {string} [fields] the comma-separated fields requested on model
 */
async function redactKeysOf(model, records, fields, user, timezone) {
  const requested = fields?.split(',') ?? [];
  const keyColumns = model.primaryKeyAttributes.map((key) => model.rawAttributes[key].field);
  const associations = Object.values(model.associations).filter((association) => (
    association.associationType === 'BelongsTo'
      && !keyColumns.includes(association.identifierField)
      && [association.foreignKey, association.identifierField]
        .some((key) => requested.includes(key))
  ));

  await Promise.all(associations.map(async ({ foreignKey, targetKey, target }) => {
    const keys = [...new Set(records.map((record) => record?.[foreignKey]))]
      .filter((key) => key !== null && key !== undefined);
    if (!keys.length) return;

    let visibleKeys;
    try {
      const scope = await QueryOptions.getRelatedScope(target, user, timezone);
      if (!scope) return;

      const operators = Operators.getInstance({ Sequelize: target.sequelize.constructor });
      const visible = await target.unscoped().findAll({
        where: QueryUtils.mergeWhere(operators, { [targetKey]: keys }, scope.where),
        ...(scope.include && { include: scope.include }),
        attributes: [targetKey],
      });
      visibleKeys = new Set(visible.map((record) => String(record[targetKey])));
    } catch (error) {
      logger.warn(
        `Keys of related ${target.name} records served empty, their scope could not be checked: ${error.message}`,
      );
      visibleKeys = new Set();
    }

    records
      .filter((record) => keys.includes(record?.[foreignKey])
        && !visibleKeys.has(String(record[foreignKey])))
      .forEach((record) => {
        record[foreignKey] = null;
        if (record.dataValues) record.dataValues[foreignKey] = null;
      });
  }));
}

/**
 * Empties the foreign keys a request names in its fields, on the records of model and on their
 * to-one related records: see redactKeysOf.
 * @param {Record<string, string>} [fields] the comma-separated fields requested, by collection
 * for model and by relation for the related records
 */
async function redactForeignKeys(model, records, fields, user, timezone) {
  const associations = Object.values(model.associations)
    .filter(({ as, associationType }) => TO_ONE.includes(associationType) && fields?.[as]);

  await Promise.all([
    redactKeysOf(model, records, fields?.[model.name], user, timezone),
    ...associations.map(({ as, target }) => redactKeysOf(
      target, records.map((record) => record?.[as]).filter(Boolean), fields[as], user, timezone,
    )),
  ]);
}

export { redactForeignKeys };
export default redactRelatedRecords;
