import { pick } from 'lodash';
import { logger, Schemas } from 'forest-express';
import Operators from '../utils/operators';
import QueryUtils from '../utils/query';
import SequelizeCompatibility from '../utils/sequelize-compatibility';
import { copyRecord, valuesOf as valuesOfRecord, writeOnCopy } from '../utils/sequelize-record-copy';
import QueryOptions from './query-options';

const TO_ONE = ['BelongsTo', 'HasOne'];

const toOneOf = (model) => Object.values(model.associations)
  .filter(({ associationType }) => TO_ONE.includes(associationType));

/**
 * Finds records by primary key: the condition selecting them, and a key to match them by, in which
 * a number and the same number as a string are equal. Built from the raw key values, so composite
 * keys need no packing into strings.
 */
function primaryKeysOf(model) {
  const names = Object.keys(model.primaryKeys);
  const { OR } = Operators.getInstance({ Sequelize: model.sequelize.constructor });
  const comparable = (value) => (['number', 'bigint'].includes(typeof value) ? String(value) : value);
  // A related record given as its bare key, which the serializer accepts as a relationship id.
  const valuesOf = (record) => (typeof record === 'object' || names.length !== 1
    ? valuesOfRecord(record) : { [names[0]]: record });
  return {
    names,
    isKeyed: (record) => names.every((name) => (valuesOf(record)[name] ?? null) !== null),
    keyOf: (record) => JSON.stringify(names.map((name) => comparable(valuesOf(record)[name]))),
    whereOf: (records) => (names.length === 1
      ? { [names[0]]: [...new Set(records.map((record) => valuesOf(record)[names[0]]))] }
      : { [OR]: records.map((record) => pick(valuesOf(record), names)) }),
  };
}

function emptyValue(record, name) {
  record[name] = null;
  if (record.dataValues) record.dataValues[name] = null;
}
const inPlace = { hide: emptyValue, warn: (_collection, message) => logger.warn(message) };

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
async function redactRelatedRecords(model, records, user, timezone, { hide, warn } = inPlace) {
  await Promise.all(toOneOf(model).map(async ({ as, target }) => {
    const loaded = records.filter((record) => record?.[as]);
    if (!loaded.length) return;

    const keys = primaryKeysOf(target);
    const keyed = loaded.map((record) => record[as]).filter(keys.isKeyed);
    let visibleKeys = new Set();

    try {
      // Not flagged, or without a primary key to match the loaded records: served as stored.
      const scope = await QueryOptions.getRelatedScope(target, user, timezone);
      if (!scope) return;

      if (keyed.length) {
        const operators = Operators.getInstance({ Sequelize: target.sequelize.constructor });
        const visible = await target.unscoped().findAll({
          where: QueryUtils.mergeWhere(operators, keys.whereOf(keyed), scope.where),
          ...(scope.include && { include: scope.include }),
          attributes: keys.names,
        });
        visibleKeys = new Set(visible.map(keys.keyOf));
      }
      if (keyed.length < loaded.length) throw new Error('loaded without their primary key');
    } catch (error) {
      warn(
        target.name,
        `Related ${target.name} records served empty, their scope could not be checked: ${error.message}`,
      );
    }

    loaded
      .filter((record) => !visibleKeys.has(keys.keyOf(record[as])))
      .forEach((record) => hide(record, as));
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
async function redactKeysOf(
  model, records, fields, user, timezone, { hide, warn } = inPlace,
) {
  const requested = fields?.split(',') ?? [];
  const keyColumns = model.primaryKeyAttributes.map((key) => model.rawAttributes[key].field);
  const associations = Object.values(model.associations).filter((association) => (
    association.associationType === 'BelongsTo'
      && !keyColumns.includes(association.identifierField)
      && [association.foreignKey, association.identifierField]
        .some((key) => requested.includes(key))
  ));

  await Promise.all(associations.map(async ({ foreignKey, targetKey, target }) => {
    // Read as stored: a getter on the key would give a value the scope query cannot match.
    const storedKey = (record) => (record ? valuesOfRecord(record)[foreignKey] : undefined);
    const keys = [...new Set(records.map(storedKey))]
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
      visibleKeys = new Set(visible.map((record) => String(valuesOfRecord(record)[targetKey])));
    } catch (error) {
      warn(
        target.name,
        `Keys of related ${target.name} records served empty, their scope could not be checked: ${error.message}`,
      );
      visibleKeys = new Set();
    }

    records
      .filter((record) => keys.includes(storedKey(record))
        && !visibleKeys.has(String(storedKey(record))))
      .forEach((record) => hide(record, foreignKey));
  }));
}

/**
 * Empties the foreign keys a request names in its fields, on the records of model and on their
 * to-one related records: see redactKeysOf.
 * @param {Record<string, string>} [fields] the comma-separated fields requested, by collection
 * for model and by relation for the related records
 */
async function redactForeignKeys(model, records, fields, user, timezone) {
  const associations = toOneOf(model).filter(({ as }) => fields?.[as]);

  await Promise.all([
    redactKeysOf(model, records, fields?.[model.name], user, timezone),
    ...associations.map(({ as, target }) => redactKeysOf(
      target, records.map((record) => record?.[as]).filter(Boolean), fields[as], user, timezone,
    )),
  ]);
}

/**
 * Reads again, as stored, the records selected through the scopes of related collections: filters,
 * searches and sorts apply these scopes, while code calling the getter itself works with the full
 * record. A model without a primary key has no way to find its rows again, so its hidden related
 * records stay empty.
 * @param {sequelize.model} model the model the records were selected from, its segment applied, so
 * that the soft-deleted rows a segment lists are found again
 * @param {object} options the attributes and includes to load, see QueryOptions.storedOptions
 */
async function readAsStored(model, records, options) {
  const keys = primaryKeysOf(model);
  if (!records.length || !keys.names.length) return records;

  const stored = await model.findAll(SequelizeCompatibility.postProcess(model, {
    // The rows are already selected: a limit the segment sets would leave some of them out.
    ...options, where: keys.whereOf(records), limit: null, offset: null,
  }));
  const storedByKey = new Map(stored.map((record) => [keys.keyOf(record), record]));
  return records.map((record) => storedByKey.get(keys.keyOf(record)) ?? record);
}

/** The related records a record holds loaded, less those hidden: [relation, record, its model]. */
const relatedRecordsOf = (model, record, hidden) => toOneOf(model)
  .filter(({ as }) => typeof record[as] === 'object' && record[as] && !hidden.get(record)?.has(as))
  .map(({ as, target }) => [as, record[as], target]);

/** Every key and related record to hide, however deep the related records were loaded. */
async function findHidden(model, records, user, timezone, output, seen = new Set()) {
  const unseen = [...new Set(records)]
    .filter((record) => typeof record === 'object' && record && !seen.has(record));
  if (!unseen.length) return;
  unseen.forEach((record) => seen.add(record));

  const everyField = Object.keys(model.rawAttributes).join(',');
  await Promise.all([
    redactKeysOf(model, unseen, everyField, user, timezone, output),
    redactRelatedRecords(model, unseen, user, timezone, output),
    ...toOneOf(model).map(({ as, target }) => findHidden(
      target, unseen.map((record) => record[as]), user, timezone, output, seen,
    )),
  ]);
}

function holdsHidden(model, record, hidden, seen = new Set()) {
  if (hidden.has(record)) return true;
  if (seen.has(record)) return false;
  seen.add(record);
  return relatedRecordsOf(model, record, hidden)
    .some(([, related, target]) => holdsHidden(target, related, hidden, seen));
}

/** A copy of a record and of the related records it holds, with the hidden ones empty. */
function copyWithoutHidden(model, record, hidden, copies = new Map()) {
  if (copies.has(record)) return copies.get(record);

  const copy = copyRecord(record);
  copies.set(record, copy);

  // A smart field value an earlier serialization wrote may come from a record hidden here. One
  // custom code set itself is dropped with it, as nothing tells them apart.
  (Schemas.schemas[model.name]?.fields ?? [])
    .filter(({
      field, isVirtual, get, value,
    }) => (
      isVirtual && (get || value) && Object.hasOwnProperty.call(copy, field)))
    .forEach(({ field }) => { delete copy[field]; });

  (hidden.get(record) ?? []).forEach((name) => writeOnCopy(copy, name, null));
  relatedRecordsOf(model, record, hidden).forEach(([as, related, target]) => {
    writeOnCopy(copy, as, copyWithoutHidden(target, related, hidden, copies));
  });
  return copy;
}

/**
 * The records to serve for records read as stored: a copy where the scope of a related collection
 * hides something, the record given otherwise. The records given are never modified. Every foreign
 * key is checked, since a serializer may write one the request does not name. A collection whose
 * scope cannot be checked is warned about once.
 */
async function redactCopies(model, records, user, { timezone } = {}) {
  const hidden = new Map();
  const warned = new Set();
  await findHidden(model, records, user, timezone || 'UTC', {
    hide: (record, name) => {
      if (!hidden.has(record)) hidden.set(record, new Set());
      hidden.get(record).add(name);
    },
    warn: (collection, message) => {
      if (!warned.has(collection)) logger.warn(message);
      warned.add(collection);
    },
  });
  if (!hidden.size) return records;

  return records.map((record) => (
    record && holdsHidden(model, record, hidden)
      ? copyWithoutHidden(model, record, hidden)
      : record
  ));
}

export { readAsStored, redactCopies, redactForeignKeys };
export default redactRelatedRecords;
