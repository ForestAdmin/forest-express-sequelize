/**
 * The connection defining the model, or the only one there is. When several define it, the last one
 * as forest-express does, or none if their dialects differ, since the pattern depends on it.
 */
function findConnection(connections, modelName) {
  const all = Object.values(connections ?? {});
  if (all.length === 1) return all[0];

  const defining = all.filter(({ models }) => models?.[modelName]);
  const last = defining[defining.length - 1];
  const sameDialect = defining.every(({ options }) => options?.dialect === last.options?.dialect);
  return sameDialect ? last : undefined;
}

function makeParseFilter(FiltersParser, publicExports) {
  /**
   * @param {*} filter
   * @param {*} modelSchema
   * @param {string} timezone
   * @returns {Promise<any>} Sequelize condition
   */
  return function parseFilter(filter, modelSchema, timezone) {
    if (!publicExports.opts) throw new Error('Liana must be initialized before using parseFilter');

    const parser = new FiltersParser(modelSchema, timezone, {
      ...publicExports.opts,
      connection: findConnection(publicExports.opts.connections, modelSchema.name),
    });

    return parser.perform(JSON.stringify(filter));
  };
}

module.exports = makeParseFilter;
