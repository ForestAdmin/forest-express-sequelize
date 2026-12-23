import {
  BaseFiltersParser, logger, Schemas, scopeManager,
} from 'forest-express';
import _ from 'lodash';
import { isMSSQL } from '../utils/database';
import ObjectTools from '../utils/object-tools';
import Operators from '../utils/operators';
import Orm from '../utils/orm';
import QueryUtils from '../utils/query';
import SequelizeCompatibility from '../utils/sequelize-compatibility';
import { ErrorHTTP422 } from './errors';
import FiltersParser from './filters-parser';
import PrimaryKeysManager from './primary-keys-manager';
import QueryBuilder from './query-builder';
import SearchBuilder from './search-builder';

const TO_ONE = ['HasOne', 'BelongsTo'];

/**
 * A condition matching the rows of model that the query options select, by primary key, so
 * conditions written for one join can be applied from another.
 *
 * Returns null, and the caller falls back to filtering the relations on their stored values, when:
 * - model has no primary key;
 * - its key is composite and the connection sets `minifyAliases`, which renames the aliases the
 *   match would name;
 * - its key is composite and the scope joins a relation under `alias`, which would hide the
 *   enclosing row from the match.
 * @param {string} alias the alias model has in the query the condition goes into
 * @returns {*} the condition, or null in the cases above
 */
function primaryKeyCondition(model, { where, include }, alias) {
  const keys = model.primaryKeyAttributes;
  const { sequelize } = model;
  const { AND, EQ, IN } = Operators.getInstance({ Sequelize: sequelize.constructor });

  if (keys.length === 1) {
    const sql = SequelizeCompatibility.selectSql(model, { where, include, attributes: keys });
    return { [keys[0]]: { [IN]: sequelize.literal(`(${sql})`) } };
  }
  if (!keys.length || sequelize.options.minifyAliases) return null;

  // A join of the subquery under the enclosing row's alias would hide that row from it.
  const aliases = (includes, prefix = '') => (includes ?? []).flatMap((relation) => [
    `${prefix}${relation.as}`, ...aliases(relation.include, `${prefix}${relation.as}->`),
  ]);
  if (aliases(include).includes(alias)) return null;

  // Under its own alias, so each key column compares with the row of the enclosing query.
  const sameKey = keys.map((key) => ({
    [key]: { [EQ]: sequelize.col(`${alias}.${model.rawAttributes[key].field}`) },
  }));
  const sql = SequelizeCompatibility.selectSql(model, {
    where: { [AND]: [where, ...sameKey].filter(Boolean) },
    include,
    attributes: keys,
    tableAs: 'forest_scoped',
  });
  return { [AND]: [sequelize.literal(`EXISTS (${sql})`)] };
}

/**
 * The BelongsTo associations of model whose foreign key is `field`: several may share one key. A
 * foreign key that is also a primary key, named by its attribute or its column, identifies the
 * record itself, so it has none.
 */
function belongsToOfKey(model, field) {
  const keys = model.primaryKeyAttributes.flatMap((key) => [key, model.rawAttributes[key].field]);
  if (keys.includes(field)) return [];
  return _.values(model.associations).filter((association) => (
    association.associationType === 'BelongsTo'
      && [association.foreignKey, association.identifierField].includes(field)
  ));
}

/**
 * A condition on a foreign key, read through every field given: the related keys of the relations
 * holding it. It is served only when each of them shows its record, else it reads as empty.
 */
function conditionOnSharedKey(condition, [field, ...others]) {
  const read = { ...condition, field };
  if (!others.length) return read;

  const { operator, value } = condition;
  const matchesEmpty = operator === 'blank' || (operator === 'equal' && _.isNil(value));
  return {
    aggregator: matchesEmpty ? 'or' : 'and',
    conditions: [read, ...others.map((other) => (
      { field: other, operator: matchesEmpty ? 'blank' : 'present', value: null }
    ))],
  };
}

/** Whether `name` is an attribute of model, its column or a field of its schema, as written. */
function holdsField(model, name) {
  return _.has(model.rawAttributes, [name])
    || _.some(model.rawAttributes, { field: name })
    || _.some(Schemas.schemas[model.name]?.fields, { field: name });
}

/** Whether `name` is a JSON attribute of model: a filter may name a path in it. */
function holdsJson(model, name) {
  return ['JSON', 'JSONB'].includes(_.get(model.rawAttributes, [name, 'type', 'key']));
}

/**
 * Sequelize query options generator which is configured using forest admin concepts (filters,
 * search, segments, ...).
 * Those can be used for update, findAll, destroy, ...
 */
class QueryOptions {
  /**
   * Query options which can be used with sequelize.
   * i.e: Books.findAll(queryOptions.sequelizeOptions);
   */
  get sequelizeOptions() {
    const options = {};
    if (this._sequelizeWhere) options.where = this._sequelizeWhere;
    if (this._sequelizeInclude) options.include = this._sequelizeInclude;
    if (this._sequelizeOrder.length) options.order = this._sequelizeOrder;
    if (this._offset !== undefined && this._limit !== undefined) {
      options.offset = this._offset;
      options.limit = this._limit;
    }

    if (this._requestedFields.size && !this._hasRequestedSmartFields) {
      // Restricting loaded fields on the root model is opt-in with sequelize to avoid
      // side-effects as this was not supported historically and it would probably break
      // smart fields.
      // @see https://github.com/ForestAdmin/forest-express-sequelize/blob/7d7ad0/src/services/resources-getter.js#L142

      const simpleSchemaFields = this._schema.fields
        .filter((field) => !field.reference)
        .map((field) => field.field);
      options.attributes = [...this._requestedFields]
        .filter((field) => simpleSchemaFields.includes(field));
      options.attributes.push(...this._schema.primaryKeys);
    }

    return SequelizeCompatibility.postProcess(this._model, options);
  }

  /**
   * Used to support segments defined as a sequelize scope.
   * This feature is _not_ in the documentation, but support should be kept.
   */
  get sequelizeScopes() {
    return this._scopes;
  }

  /** Compute sequelize query `.where` property */
  get _sequelizeWhere() {
    const operators = Operators.getInstance({ Sequelize: this._Sequelize });

    switch (this._where.length) {
      case 0:
        return null;
      case 1:
        return this._where[0];
      default:
        return QueryUtils.mergeWhere(operators, ...this._where);
    }
  }

  /** Compute sequelize query `.include` property */
  get _sequelizeInclude() {
    return this._buildInclude();
  }

  /**
   * What to load to read the selected records again as stored, when a relation was joined through
   * a scope; null otherwise.
   * @see readAsStored
   */
  get storedOptions() {
    if (!this._buildInclude()?.some(({ as }) => this._relatedScopes[as])) return null;

    const { attributes } = this.sequelizeOptions;
    const include = this._buildInclude({ asStored: true });
    return { ...(attributes && { attributes }), ...(include && { include }) };
  }

  _buildInclude({ asStored = false } = {}) {
    const loaded = [...this._requestedFields, ...this._requestedRelations, ...this._neededFields];
    // A relation joined only to sort on its key loads that key, unless it is loaded whole.
    const isLoadedWhole = (as) => loaded.includes(as)
      && !loaded.some((field) => field.startsWith(`${as}.`));
    const fields = asStored ? loaded : [
      ...loaded,
      ...[...this._sortedKeys].filter((field) => !isLoadedWhole(field.split('.')[0])),
    ];
    const include = [
      ...new QueryBuilder().getIncludes(this._model, fields),
      ...this._customerIncludes,
    ].map((given) => {
      // Includes added by smart field searches may name the association or the model alone.
      const relation = SequelizeCompatibility.normalizeInclude(this._model, given);
      const as = relation.as ?? relation.association?.as;
      // The rows are already selected: a condition the include brings would hide stored values.
      if (asStored) {
        return {
          ...relation, as, where: undefined, required: false,
        };
      }

      const where = this._relatedScopes[as];
      const nested = Object.values(this._nestedJoins[as] ?? {});
      const joined = nested.length
        ? { ...relation, include: [relation.include ?? [], nested].flat() }
        : relation;
      if (!where) return joined;

      // Not required unless the include asks: a related record the scope hides joins as empty, and
      // its row is kept. A condition the include brings still filters the rows.
      return {
        ...joined,
        as,
        required: relation.required ?? false,
        [SequelizeCompatibility.JOIN_CONDITION]: where,
      };
    });

    return include.length ? include : null;
  }

  /** Compute sequelize query `.order` property */
  get _sequelizeOrder() {
    if (isMSSQL(this._model.sequelize)) {
      // Work around sequelize bug: https://github.com/sequelize/sequelize/issues/11258
      const primaryKeys = Object.keys(this._model.primaryKeys);
      return this._order.filter((order) => !primaryKeys.includes(order[0]));
    }

    return this._order;
  }

  get _hasRequestedSmartFields() {
    return this._schema.fields
      .some((field) => field.isVirtual && this._requestedFields.has(field.field));
  }

  /**
   * @param {sequelize.model} model Sequelize model that should be targeted
   * @param {boolean} options.includeRelations Include BelongsTo and HasOne relations by default
   * @param {boolean} options.tableAlias Alias that will be used for this table on the final query
   *  This should have been handled by sequelize but it was needed in order to use
   *  sequelize.fn('lower', sequelize.col('<alias>.col')) in the search-builder with
   *  has-many-getter.
   */
  constructor(model, options = {}) {
    this._Sequelize = model.sequelize.constructor;
    this._schema = Schemas.schemas[model.name];
    this._model = model.unscoped();
    this._options = options;

    // Used to compute relations that will go in the final 'include'
    this._requestedFields = new Set();
    this._requestedRelations = new Set();
    this._neededFields = new Set();
    this._sortedKeys = new Set();
    this._scopes = []; // @see sequelizeScopes getter

    // Other sequelize params
    this._where = [];
    this._order = [];
    this._offset = undefined;
    this._limit = undefined;
    this._customerIncludes = [];
    this._relatedScopes = {}; // @see applyRelatedScopes
    this._nestedJoins = {}; // @see _joinNestedForeignKey

    if (this._options.includeRelations) {
      _.values(this._model.associations)
        .filter((association) => TO_ONE.includes(association.associationType))
        .forEach((association) => this._requestedRelations.add(association.associationAccessor));
    }
  }

  /**
   * Add the required includes from a list of field names.
   * @param {string[]} fields Fields of HasOne and BelongTo relations are
   *  accepted (ie. 'book.name').
   * @param {string[]} fields the output of the extractRequestedFields() util function
   * @param {boolean} applyOnRootModel restrict fetched fields also on the root
   */
  async requireFields(fields) {
    if (fields) {
      fields.forEach((field) => this._requestedFields.add(field));
    }
  }

  /**
   * Filter resulting query set with packed primary ids.
   * This works both for normal collection, and those which use composite primary keys.
   * @param {string[]} recordIds Packed record ids
   */
  async filterByIds(recordIds) {
    this._where.push(new PrimaryKeysManager(this._model).getRecordsConditions(recordIds));
  }

  /**
   * Apply condition tree to those query options (scopes, user filters, charts, ...)
   * @param {*} filters standard forest filters
   * @param {string} timezone timezone of the user (required if filtering on dates)
   */
  async filterByConditionTree(filters, timezone) {
    if (!filters) return;

    // A foreign key of a relation joined through its scope is read as the relation is served.
    const servedColumns = {};
    const readKeys = async (node) => {
      // Told apart as the parser does. It refuses a group with no list of conditions.
      if (node?.aggregator) {
        return Array.isArray(node.conditions)
          ? { ...node, conditions: await Promise.all(node.conditions.map(readKeys)) }
          : node;
      }
      this._checkField(node?.field, ':');
      const keys = this._scopedForeignKeys(node?.field)
        .map(({ as, targetKey }) => `${as}:${targetKey}`);
      if (keys.length) return conditionOnSharedKey(node, keys);
      const nested = await this._joinNestedForeignKey(node?.field, ':');
      if (nested) {
        const { relation, association: { as, targetKeyField } } = nested;
        servedColumns[node.field] = `$${relation}.${as}.${targetKeyField}$`;
      }
      return node;
    };
    const tree = await readKeys(BaseFiltersParser.parseFiltersString(filters));
    await this._filterByTree(tree, timezone, servedColumns);
  }

  /**
   * Apply a condition tree, reading every field as stored but those of servedColumns.
   * @param {Record<string, string>} [servedColumns] the where key to read a field from, by field
   */
  async _filterByTree(filters, timezone, servedColumns = {}) {
    if (!filters) return;

    const filterParser = new FiltersParser(this._schema, timezone, {
      Sequelize: this._Sequelize, connection: this._model.sequelize,
    });
    const whereClause = await filterParser.perform(filters);
    const whereKeys = _.mapKeys(servedColumns, (column, field) => filterParser.formatField(field));
    this._where.push(_.isEmpty(whereKeys)
      ? whereClause
      : ObjectTools.mapKeysDeep(whereClause, (key) => whereKeys[key] ?? key));

    const associations = await filterParser.getAssociations(filters);
    associations.forEach((association) => this._neededFields.add(association));
  }

  /**
   * Join each to-one related collection whose scope applies to related records through that
   * scope, so a related record it hides reads as empty in filters, sorts and searches.
   * @param {*} user the user the scopes are resolved for
   * @param {string} timezone timezone of the user (required if a scope filters on dates)
   */
  async applyRelatedScopes(user, timezone) {
    this._relatedScopesContext = { user, timezone };
    const associations = _.values(this._model.associations)
      .filter((association) => TO_ONE.includes(association.associationType));

    await Promise.all(associations.map(async ({ as, target }) => {
      const condition = await this._relatedJoinCondition(target, as);
      if (condition) this._relatedScopes[as] = condition;
    }));

    // Names are checked only where such a scope can reach a key: on a relation, or on the
    // collections a related record's keys point to.
    const reached = _.uniq([...associations, ...associations
      .flatMap(({ target }) => _.values(target.associations))
      .filter(({ associationType }) => associationType === 'BelongsTo')]
      .map(({ target }) => target.name));
    const flags = await Promise.all(reached
      .map((name) => scopeManager.scopeAppliesToRelatedRecords?.(user, name)));
    this._checksFields = flags.some(Boolean);
  }

  /**
   * The condition joining a related collection through its scope, when that scope applies to
   * related records.
   * @param {sequelize.model} target the related collection
   * @param {string} as the alias it is joined under, from this collection
   */
  async _relatedJoinCondition(target, as) {
    const { user, timezone } = this._relatedScopesContext;
    const scope = await QueryOptions.getRelatedScope(target, user, timezone);
    if (!scope?.where) return null;
    if (!scope.include) return scope.where;

    // A scope going through relations of its own is checked by key: nested in this join, its
    // conditions would name the wrong aliases. Where no key can be matched, the relation is
    // filtered on as stored: see primaryKeyCondition for those cases.
    const alias = this._options.tableAlias ? `${this._options.tableAlias}->${as}` : as;
    return primaryKeyCondition(target, scope, alias);
  }

  /**
   * Refuse a field the models do not hold under that very name. A filter or a sort names a field
   * as the schema does. Only when a scope applying to related records can reach the request, as
   * applyRelatedScopes found: otherwise names are read as the database reads them.
   * @param {string} field a field name of this collection, such as 'book:authorId'
   * @param {string} separator what separates the relation from its field
   */
  _checkField(field, separator) {
    if (!this._checksFields || typeof field !== 'string') return;

    const [first, name] = field.split(separator);
    let held;
    if (name === undefined) {
      held = holdsField(this._model, first) || holdsJson(this._model, first.split('.')[0]);
    } else if (_.has(this._model.associations, [first])) {
      held = holdsField(this._model.associations[first].target, name);
    } else {
      // A smart relationship: its own filter reads the condition.
      held = _.some(this._schema?.fields, { field: first, isVirtual: true });
    }
    if (!held) throw new ErrorHTTP422(`Field '${field}' not found on ${this._model.name}`);
  }

  /**
   * When `field` is a foreign key that a to-one related record holds, join the relation it belongs
   * to through its scope, so the key is read there as that relation is served. None when `field` is
   * no such key, or is read as stored.
   * @param {string} field a field name of this collection, such as 'book:authorId'
   * @param {string} separator what separates the relation from its field
   * @returns {Promise<{relation: string, association}|null>}
   */
  async _joinNestedForeignKey(field, separator) {
    if (!this._relatedScopesContext || typeof field !== 'string') return null;

    const [as, key] = field.split(separator);
    const relation = this._model.associations[as];
    if (!key || !TO_ONE.includes(relation?.associationType)) return null;

    const joins = await Promise.all(belongsToOfKey(relation.target, key)
      .map(async (association) => ({
        association,
        condition: await this._relatedJoinCondition(association.target, `${as}->${association.as}`),
      })));
    const [{ association, condition } = {}, ...others] = joins.filter((join) => join.condition);
    if (!association) return null;

    // The key is served only when each relation sharing it shows its record.
    const { AND, IN } = Operators.getInstance({ Sequelize: this._Sequelize });
    const { user, timezone } = this._relatedScopesContext;
    const conditions = await Promise.all(others.map(async (other) => {
      const { target, targetKey } = other.association;
      const { where, include } = await QueryOptions.getRelatedScope(target, user, timezone);
      const sql = SequelizeCompatibility.selectSql(
        target.unscoped(), { where, include, attributes: [targetKey] },
      );
      return { [association.targetKey]: { [IN]: target.sequelize.literal(`(${sql})`) } };
    }));

    this._nestedJoins[as] = {
      ...this._nestedJoins[as],
      [association.as]: {
        model: association.target.unscoped(),
        as: association.as,
        attributes: [],
        required: false,
        [SequelizeCompatibility.JOIN_CONDITION]: conditions.length
          ? { [AND]: [condition, ...conditions] }
          : condition,
      },
    };
    return { relation: as, association };
  }

  /**
   * The scope that hides related records of a collection, when the server flags it as applying
   * to related records. A collection without a primary key has its related records served as
   * stored, so it has none: filters, sorts and searches on a relation to it read its stored
   * values, the fallback primaryKeyCondition describes.
   * @param {sequelize.model} model the related collection
   * @param {*} user the user the scope is resolved for
   * @param {string} timezone timezone of the user (required if the scope filters on dates)
   * @returns {Promise<{where, include}|null>} the scope as Sequelize options, null when none
   */
  static async getRelatedScope(model, user, timezone) {
    // A forest-express release without the lookup reads as not flagged.
    if (!await scopeManager.scopeAppliesToRelatedRecords?.(user, model.name)) return null;
    if (!model.primaryKeyAttributes.length) return null;

    return QueryOptions.getScope(model, user, timezone);
  }

  /**
   * The user's scope on a collection as Sequelize options, applied as a single record read does.
   * @param {sequelize.model} model the collection
   * @param {*} user the user the scope is resolved for
   * @param {string} timezone timezone of the user (required if the scope filters on dates)
   * @returns {Promise<{where, include}>}
   */
  static async getScope(model, user, timezone) {
    const scopeOptions = new QueryOptions(model);
    await scopeOptions.filterByConditionTree(
      await scopeManager.getScopeForUser(user, model.name, true),
      timezone,
    );
    const { where, include } = scopeOptions.sequelizeOptions;
    return { where, include };
  }

  /**
   * Apply the collection's own scope. Its conditions on related fields compare the related
   * records as stored, which the join applyRelatedScopes restricted no longer holds, so a scope
   * touching such a relation is checked by key. Where no key can be matched, those relations are
   * no longer joined through their scope and the whole query filters on them as stored: see
   * primaryKeyCondition for those cases.
   * @param {*} scope the scope's condition tree
   * @param {string} timezone timezone of the user (required if filtering on dates)
   */
  async filterByScope(scope, timezone) {
    const hiddenRelated = scope && !_.isEmpty(this._relatedScopes)
      ? (await new FiltersParser(this._schema, timezone, { Sequelize: this._Sequelize })
        .getAssociations(scope)).filter((as) => this._relatedScopes[as])
      : [];
    if (!hiddenRelated.length) {
      await this._filterByTree(scope, timezone);
      return;
    }

    const stored = new QueryOptions(this._model);
    await stored.filterByConditionTree(scope, timezone);
    const condition = primaryKeyCondition(
      this._model, stored.sequelizeOptions, this._options.tableAlias ?? this._model.name,
    );
    if (condition) {
      this._where.push(condition);
      return;
    }

    hiddenRelated.forEach((as) => delete this._relatedScopes[as]);
    await this._filterByTree(scope, timezone);
  }

  /**
   * The BelongsTo associations joined through their scope whose foreign key is `field`.
   * @param {string} field a field name of this collection
   */
  _scopedForeignKeys(field) {
    if (_.isEmpty(this._relatedScopes)) return [];
    return belongsToOfKey(this._model, field).filter(({ as }) => this._relatedScopes[as]);
  }

  /**
   * The foreign key that several relations share, empty unless each of them shows its record.
   * @param {Array} associations the associations, joined through their scope
   */
  _sharedKey(associations) {
    const [key, ...others] = associations.map(({ as, targetKeyField }) => {
      const alias = this._options.tableAlias ? `${this._options.tableAlias}->${as}` : as;
      return [alias, targetKeyField]
        .map((name) => SequelizeCompatibility.quoteIdentifier(this._model.sequelize, name)).join('.');
    });
    const shown = others.map((other) => `${other} IS NOT NULL`).join(' AND ');
    return this._Sequelize.literal(`CASE WHEN ${shown} THEN ${key} END`);
  }

  /**
   * The column a chart aggregates for a field of this collection. The foreign key of a relation
   * joined through its scope reads the related key, as the relation is served. When several
   * relations share the key, the rows one of them serves as empty are left out, as an aggregate
   * ignores them: call it before reading sequelizeOptions.
   * @param {string} fieldName a field name of this collection
   */
  aggregateColumn(fieldName) {
    const [association, ...others] = this._scopedForeignKeys(fieldName);
    const { NE } = Operators.getInstance({ Sequelize: this._Sequelize });
    others.forEach(({ as, targetKeyField }) => {
      this._where.push({ [`$${as}.${targetKeyField}$`]: { [NE]: null } });
    });
    return association
      ? `${association.as}.${association.targetKeyField}`
      : `${this._model.name}.${Orm.getColumnName(this._schema, fieldName)}`;
  }

  /**
   * Leave out the rows whose related record exists but is hidden by its scope, so a chart
   * grouping on its fields does not count them as empty. Rows with no related record are kept.
   * @param {string} as name of a to-one association that applyRelatedScopes joined
   */
  async excludeHiddenRelated(as) {
    if (!this._relatedScopes[as]) return;

    const association = this._model.associations[as];
    const { target } = association;
    const [targetKey, rootColumn] = association.associationType === 'BelongsTo'
      ? [association.targetKey, association.identifierField]
      : [association.foreignKey, association.sourceKeyField];
    const operators = Operators.getInstance({ Sequelize: this._Sequelize });
    // Under its own alias, so the condition reaches this query's row even when both are one table.
    const related = SequelizeCompatibility.selectSql(target, {
      attributes: [targetKey],
      where: {
        // The association's own scope, which Sequelize adds to the join.
        ...association.scope,
        [targetKey]: { [operators.EQ]: this._Sequelize.col(`${this._model.name}.${rootColumn}`) },
      },
      tableAs: 'forest_related',
    });

    this._where.push({
      [operators.OR]: [
        { [`$${as}.${target.primaryKeyField}$`]: { [operators.NE]: null } },
        this._Sequelize.literal(`NOT EXISTS (${related})`),
      ],
    });
  }

  /**
   * Retrict rows to those matching a search string
   * @param {string} search search string
   * @param {boolean} searchExtended if truthy, enable search in relations
   */
  async search(search, searchExtended) {
    if (!search) return [];

    const options = { Sequelize: this._Sequelize };
    const fieldNames = this._requestedFields.size ? [...this._requestedFields] : null;
    const helper = new SearchBuilder(this._model, options, { search, searchExtended }, fieldNames);

    const { conditions, include } = await helper.performWithSmartFields(this._options.tableAlias);
    if (conditions) {
      this._where.push(conditions);
    } else {
      this._where.push(this._Sequelize.literal('(0=1)'));
    }

    if (include) {
      if (Array.isArray(include)) {
        this._customerIncludes.push(...include);
      } else {
        this._customerIncludes.push(include);
      }
    }

    return helper.getFieldsSearched();
  }

  /**
   * Apply a forestadmin segment
   * @param {string} name name of the segment (from the querystring)
   * @param {string} segmentQuery SQL query of the segment (also from querystring)
   */
  async segment(name) {
    if (!name) return;

    const segment = this._schema.segments?.find((s) => s.name === name);

    // Segments can be provided as a sequelize scope (undocumented).
    if (segment?.scope) {
      this._scopes.push(segment.scope);
    }

    // ... or as a function which returns a sequelize where clause ...
    if (typeof segment?.where === 'function') {
      this._where.push(await segment.where());
    }
  }

  /**
   * Apply a segment query.
   * FIXME: Select SQL injection allows to fetch any information from database.
   * @param {string} query
   */
  async segmentQuery(query) {
    if (!query) return;

    const primaryKey = _.values(this._model.primaryKeys)[0].field;
    const queryToFilterRecords = query.trim();

    try {
      const options = { type: this._Sequelize.QueryTypes.SELECT };
      const records = await this._model.sequelize.query(queryToFilterRecords, options);
      const recordIds = records.map((result) => result[primaryKey] || result.id);

      this.filterByIds(recordIds);
    } catch (error) {
      const errorMessage = `Invalid SQL query for this Live Query segment:\n${error.message}`;
      logger.error(errorMessage);
      throw new ErrorHTTP422(errorMessage);
    }
  }

  /**
   * Apply sort instructions from a sort string in the form 'field', '-field' or 'field.subfield',
   * several of them comma-separated: 'field,-otherField'.
   * @param {string} sortString a sort string
   */
  async sort(sortString) {
    if (!sortString) return;

    const sorts = await Promise.all(sortString.split(',').filter(Boolean).map(async (sortChunk) => {
      const [field, order] = sortChunk[0] === '-'
        ? [sortChunk.substring(1), 'DESC']
        : [sortChunk, 'ASC'];
      this._checkField(field, '.');
      return { field, order, nested: await this._joinNestedForeignKey(field, '.') };
    }));

    sorts.forEach(({ field, order, nested }) => {
      if (nested) {
        const { relation, association } = nested;
        this._order.push([relation, association.as, association.targetKey, order]);
        this._neededFields.add(field);
        return;
      }

      const [association, ...others] = this._scopedForeignKeys(field);
      if (others.length) {
        this._order.push([this._sharedKey([association, ...others]), order]);
        [association, ...others]
          .forEach(({ as, targetKey }) => this._sortedKeys.add(`${as}.${targetKey}`));
        return;
      }
      const sortField = association ? `${association.as}.${association.targetKey}` : field;

      if (sortField.includes('.')) {
        // Sort on the belongsTo displayed field
        const [associationName, fieldName] = sortField.split('.');
        this._order.push([associationName, fieldName, order]);
        (association ? this._sortedKeys : this._neededFields).add(sortField);
      } else {
        this._order.push([sortField, order]);
      }
    });
  }

  /**
   * Apply pagination.
   * When called with invalid parameters the query will be paginated using default values.
   * @param {number|string} number page number (starting at one)
   * @param {number|string} size page size
   */
  async paginate(number, size) {
    const limit = Number.parseInt(size, 10);
    const offset = (Number.parseInt(number, 10) - 1) * limit;

    if (offset >= 0 && limit > 0) {
      this._offset = offset;
      this._limit = limit;
    } else {
      this._offset = 0;
      this._limit = 10;
    }
  }
}

module.exports = QueryOptions;
