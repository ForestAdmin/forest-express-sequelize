/** The connection defining the model, or the only one there is. */
function findConnection(connections, modelName) {
  const all = Object.values(connections ?? {});
  return all.find(({ models }) => models?.[modelName]) ?? (all.length === 1 ? all[0] : undefined);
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
