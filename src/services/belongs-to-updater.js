const _ = require('lodash');
const { scopeManager } = require('forest-express');
const orm = require('../utils/orm');
const associationRecord = require('../utils/association-record');
const Operators = require('../utils/operators');
const QueryUtils = require('../utils/query');
const QueryOptions = require('./query-options');

class BelongsToUpdater {
  /**
   * @param scopeContext { user, timezone } from forest-express: when given, a has-one write is
   * restricted to the user's scope on the linked collection, as the v2 agent does.
   */
  constructor(model, assoc, opts, params, data, scopeContext) {
    this.model = model;
    this.assoc = assoc;
    this.opts = opts;
    this.params = params;
    this.data = data;
    this.scopeContext = scopeContext;
  }

  // WORKAROUND: Make the hasOne associations update work while waiting
  //             for the Sequelize 4 release with the fix of the following
  //             issue: https://github.com/sequelize/sequelize/issues/6069
  async _getTargetKey(association) {
    const pk = this.data.data.id;
    const targetKeyIsPrimaryKey = association.targetKey === association.target.primaryKeyAttribute;
    let targetKey = pk;

    if (association.associationType === 'HasOne' || !targetKeyIsPrimaryKey) {
      const record = await associationRecord.get(association.target, pk);
      if (association.associationType === 'HasOne') {
        targetKey = record;
      } else if (!targetKeyIsPrimaryKey) {
        // NOTICE: special use case with foreign key non pointing to a primary key
        targetKey = record[association.targetKey];
      }
    }

    return targetKey;
  }

  async _scopedOptions(target) {
    const { user, timezone } = this.scopeContext;
    const queryOptions = new QueryOptions(target);
    await queryOptions.filterByConditionTree(
      await scopeManager.getScopeForUser(user, target.name, true),
      timezone,
    );
    return queryOptions.sequelizeOptions;
  }

  /**
   * Unlike the setter, a record linked so far outside the scope stays linked, so the parent may
   * end up with two linked records, as on the v2 agent.
   */
  async _replaceHasOneInScope(record, association) {
    const {
      target, foreignKey, sourceKey, scope: associationScope = {},
    } = association;
    const parentValue = record[sourceKey];
    if (parentValue === null || parentValue === undefined) return;

    const newId = this.data?.data?.id ?? null;
    const primaryKey = target.primaryKeyAttribute;
    const operators = Operators.getInstance({ Sequelize: target.sequelize.constructor });
    const { where: scopeWhere, include } = await this._scopedOptions(target);
    const findInScope = (where) => target.unscoped().findAll({
      where: QueryUtils.mergeWhere(operators, where, scopeWhere),
      include,
    });

    const linked = await findInScope({
      [foreignKey]: parentValue,
      ...associationScope,
      ...(newId === null ? {} : { [primaryKey]: { [operators.NE]: newId } }),
    });
    const [newRecord] = newId === null ? [] : await findInScope({ [primaryKey]: newId });

    // Saved one by one, so model hooks run as they do through the setter.
    await linked.reduce(async (previous, linkedRecord) => {
      await previous;
      linkedRecord.set(foreignKey, null);
      await linkedRecord.save({ fields: [foreignKey] });
    }, Promise.resolve());

    const link = { [foreignKey]: parentValue, ...associationScope };
    if (!newRecord || _.isMatch(newRecord.get(), link)) return;

    newRecord.set(link);
    await newRecord.save({ fields: Object.keys(link) });
  }

  async perform() {
    const { associationName, recordId } = this.params;
    const record = await orm.findRecord(this.model, recordId);
    const association = Object.values(this.model.associations)
      .find((a) => a.associationAccessor === associationName);
    const setterName = `set${_.upperFirst(associationName)}`;
    const options = { fields: null };

    if (association?.associationType === 'HasOne' && this.scopeContext) {
      return this._replaceHasOneInScope(record, association);
    }

    if (association && this.data.data) {
      const targetKey = await this._getTargetKey(association);

      // NOTICE: Enable model hooks to change fields values during an association update.
      return record[setterName](targetKey, options);
    }

    return record[setterName](null, options);
  }
}

BelongsToUpdater.restrictsHasOneToScope = true;

module.exports = BelongsToUpdater;
