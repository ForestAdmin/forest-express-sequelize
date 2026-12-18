import ObjectTools from './object-tools';
import Operators from './operators';
import QueryUtils from './query';

/**
 * Holds the condition of an include's join: it restricts which related record joins, never which
 * rows are returned. The include's own `where` is bubbled up as usual, then replaced by it.
 */
const JOIN_CONDITION = Symbol('joinCondition');

function queryGenerator(sequelize) {
  const queryInterface = sequelize.getQueryInterface();
  return queryInterface.queryGenerator ?? queryInterface.QueryGenerator;
}

/** A table alias or a column name, quoted for the dialect of the connection. */
function quoteIdentifier(sequelize, name) {
  return queryGenerator(sequelize).quoteIdentifier(name);
}

/**
 * The SELECT that model.findAll(options) would run, as SQL to nest in another query. It goes
 * through the steps findAll takes before generating its SQL, so includes and paranoid models read
 * as they do in a list, with the model's default scope conditions. Included models select no
 * column of their own.
 */
function selectSql(model, options) {
  const withoutAttributes = (includes) => includes?.map((include) => ({
    ...include,
    attributes: [],
    ...(include.include && { include: withoutAttributes(include.include) }),
  }));
  const selectOptions = {
    ...options,
    // The joins read the root alias from `as`, the columns from `tableAs`.
    ...(options.tableAs && { as: options.tableAs }),
    include: withoutAttributes(options.include),
    raw: true,
  };
  if (!selectOptions.include) delete selectOptions.include;

  // The default scope's conditions and paranoid choice, which a join applies too. Its other options
  // would change what the subquery selects.
  // ponytail: a default scope's includes are left out, so a related record only they leave out
  // reads as present here; carry them over if such scopes show up on flagged collections.
  const scopeWhere = model._scope?.where;
  if (model._scope?.paranoid === false) selectOptions.paranoid = false;
  if (scopeWhere) {
    const { AND } = Operators.getInstance({ Sequelize: model.sequelize.constructor });
    selectOptions.where = selectOptions.where
      ? { [AND]: [scopeWhere, selectOptions.where] }
      : scopeWhere;
  }
  // Sequelize 4 names this step _conformOptions, which also expands object-shaped attributes.
  (model._conformIncludes ?? model._conformOptions).call(model, selectOptions, model);
  model._expandIncludeAll(selectOptions);
  if (selectOptions.include) {
    selectOptions.hasJoin = true;
    model._validateIncludedElements(selectOptions);
  }
  model.sequelize.constructor.Utils.mapFinderOptions(selectOptions, model);
  model._paranoidClause(model, selectOptions);

  const sql = queryGenerator(model.sequelize)
    .selectQuery(model.getTableName(), selectOptions, model);
  return sql.replace(/;\s*$/, '');
}

/**
 * Extract all where conditions along the include tree, and bubbles them up to the top in-place.
 * This allows to work around a sequelize quirk that cause nested 'where' to fail when they
 * refer to relation fields from an intermediary include (ie '$book.id$').
 *
 * This happens when forest admin filters on relations are used.
 *
 * @see https://sequelize.org/master/manual/eager-loading.html#complex-where-clauses-at-the-top-level
 * @see https://github.com/ForestAdmin/forest-express-sequelize/blob/7d7ad0/src/services/filters-parser.js#L104
 */
function bubbleWheresInPlace(operators, options) {
  const parentIncludeList = options.include ?? [];

  parentIncludeList.forEach((include) => {
    bubbleWheresInPlace(operators, include);

    // Already the join condition when the include is processed a second time.
    if (include.where && include.where !== include[JOIN_CONDITION]) {
      const newWhere = ObjectTools.mapKeysDeep(include.where, (key) => {
        // Targeting a nested field, simply nest it deeper.
        if (key[0] === '$' && key[key.length - 1] === '$') {
          return `$${include.as}.${key.substring(1)}`;
        }

        // Targeting a simple field.
        // Try to resolve the column name, as sequelize does not allow using model aliases here.
        return `$${include.as}.${include.model?.rawAttributes?.[key]?.field ?? key}$`;
      });

      options.where = QueryUtils.mergeWhere(operators, options.where, newWhere);
      delete include.where;
    }

    if (include[JOIN_CONDITION]) include.where = include[JOIN_CONDITION];
  });
}

/**
 * Includes can be expressed in different ways in sequelize, which is inconvenient to
 * remove duplicate associations.
 * This convert all valid ways to perform eager loading into [{model: X, as: 'x'}].
 *
 * This is necessary as we have no control over which way customer use when writing SmartFields
 * search handlers.
 *
 * Among those:
 * - { include: [Book] }
 * - { include: [{ association: 'book' }] }
 * - { include: ['book'] }
 * - { include: [[{ as: 'book' }]] }
 * - { include: [[{ model: Book }]] }
 */
function normalizeInclude(model, include) {
  if (include.sequelize) {
    return {
      model: include,
      as: Object
        .keys(model.associations)
        .find((association) => model.associations[association].target.name === include.name),
    };
  }

  if (typeof include === 'string' && model.associations[include]) {
    return { as: include, model: model.associations[include].target };
  }

  if (typeof include === 'object') {
    if (typeof include.association === 'string' && model.associations[include.association]) {
      include.as = include.association;
      delete include.association;
    }

    if (typeof include.as === 'string' && !include.model && model.associations[include.as]) {
      const includeModel = model.associations[include.as].target;
      include.model = includeModel;
    }

    if (include.model && !include.as) {
      include.as = Object
        .keys(model.associations)
        .find((association) => model.associations[association].target.name === include.model.name);
    }
  }

  // Recurse
  if (include.include) {
    if (Array.isArray(include.include)) {
      include.include = include.include.map(
        (childInclude) => normalizeInclude(include.model, childInclude),
      );
    } else {
      include.include = [normalizeInclude(include.model, include.include)];
    }
  }

  return include;
}

/**
 * Remove duplications in a queryOption.include array in-place.
 * Using multiple times the same association yields invalid SQL when using sequelize <= 4.x
 */
function removeDuplicateAssociations(model, includeList) {
  // Remove duplicates
  includeList.sort((include1, include2) => (include1.as < include2.as ? -1 : 1));
  for (let i = 1; i < includeList.length; i += 1) {
    if (includeList[i - 1].as === includeList[i].as) {
      const newInclude = { ...includeList[i - 1], ...includeList[i] };

      if (includeList[i - 1].attributes && includeList[i].attributes) {
        // Keep 'attributes' only when defined on both sides.
        newInclude.attributes = [...new Set([
          ...includeList[i - 1].attributes,
          ...includeList[i].attributes,
        ])].sort();
      } else {
        delete newInclude.attributes;
      }

      if (includeList[i - 1].include || includeList[i].include) {
        newInclude.include = [
          ...(includeList[i - 1].include ?? []),
          ...(includeList[i].include ?? []),
        ];
      }

      includeList[i - 1] = newInclude;
      includeList.splice(i, 1);
      i -= 1;
    }
  }

  // Recurse
  includeList.forEach((include) => {
    const association = model.associations[include.as];
    if (include.include && association) {
      removeDuplicateAssociations(association.target, include.include);
    }
  });
}

exports.JOIN_CONDITION = JOIN_CONDITION;
exports.normalizeInclude = normalizeInclude;
exports.quoteIdentifier = quoteIdentifier;
exports.selectSql = selectSql;

exports.postProcess = (model, rawOptions) => {
  if (!rawOptions.include) return rawOptions;

  const options = rawOptions;
  const operators = Operators.getInstance({ Sequelize: model.sequelize.constructor });

  options.include = options.include.map((include) => normalizeInclude(model, include));
  bubbleWheresInPlace(operators, options);
  removeDuplicateAssociations(model, options.include);

  return options;
};
