import { Schemas, scopeManager } from 'forest-express';
import _ from 'lodash';
import PrimaryKeysManager from './primary-keys-manager';
import QueryOptions from './query-options';
import redactRelatedRecords, { readAsStored, redactForeignKeys } from './related-record-scopes';
import extractRequestedFields from './requested-fields-extractor';

class ResourcesGetter {
  constructor(
    model,
    lianaOptions,
    params,
    user,
    { redactRelatedRecords: redactRelated = true } = {},
  ) {
    // lianaOptions is kept for compatibility with forest-express-mongoose
    this._model = model.unscoped();
    this._params = params;
    this._user = user;
    // Code calling the getter itself, such as a smart action, reads related records as stored: only
    // what the agent serves is emptied.
    this._redact = redactRelated;
  }

  async perform() {
    return [
      await this._getRecords(),
      await this._getFieldsSearched(),
    ];
  }

  /** Count records matching current query (wo/ pagination) */
  async count() {
    const [model, options] = await this._buildQueryOptions({ forCount: true });

    // If no primary key is found, use * as a fallback for Sequelize.
    return model.count({
      ...options,
      col: _.isEmpty(this._model.primaryKeys) ? '*' : undefined,
    });
  }

  /** Load records matching current query (w/ pagination) */
  async _getRecords() {
    const [model, options, storedOptions] = await this._buildQueryOptions();
    let records = await model.findAll(options);
    if (!this._redact && storedOptions) records = await readAsStored(model, records, storedOptions);
    new PrimaryKeysManager(this._model).annotateRecords(records);
    if (!this._redact) return records;
    const { fields, timezone } = this._params;
    await redactForeignKeys(this._model, records, fields, this._user, timezone);
    return redactRelatedRecords(this._model, records, this._user, timezone);
  }

  /** Get list of fields descriptors which are used when searching (for frontend highlighting). */
  async _getFieldsSearched() {
    const { fields, search, searchExtended } = this._params;
    const requestedFields = extractRequestedFields(fields, this._model, Schemas.schemas);

    const queryOptions = new QueryOptions(this._model);
    await queryOptions.requireFields(requestedFields);
    return queryOptions.search(search, searchExtended);
  }

  /** Compute query options (shared for count and getRecords) */
  async _buildQueryOptions(buildOptions = {}) {
    const { forCount, tableAlias } = buildOptions;
    const {
      fields, filters,
      search, searchExtended, segment, segmentQuery, timezone,
    } = this._params;

    const scopeFilters = await scopeManager.getScopeForUser(this._user, this._model.name, true);

    const requestedFields = extractRequestedFields(fields, this._model, Schemas.schemas);
    const queryOptions = new QueryOptions(this._model, {
      tableAlias,
      includeRelations: searchExtended,
    });
    if (!forCount) await queryOptions.requireFields(requestedFields);
    await queryOptions.applyRelatedScopes(this._user, timezone);
    await queryOptions.search(search, searchExtended);
    await queryOptions.filterByConditionTree(filters, timezone);
    await queryOptions.filterByScope(scopeFilters, timezone);
    await queryOptions.segment(segment);
    await queryOptions.segmentQuery(segmentQuery);

    if (!forCount) {
      const { sort, page } = this._params;
      await queryOptions.sort(sort);
      await queryOptions.paginate(page?.number, page?.size);
    }

    return [
      // add scopes to model
      queryOptions.sequelizeScopes.reduce((m, scope) => m.scope(scope), this._model),
      queryOptions.sequelizeOptions,
      queryOptions.storedOptions,
    ];
  }
}

module.exports = ResourcesGetter;
