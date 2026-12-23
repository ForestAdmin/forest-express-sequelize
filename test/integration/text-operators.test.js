const Interface = require('forest-express');
const { STRING, INTEGER } = require('sequelize');
const databases = require('../databases');
const runWithConnection = require('../helpers/run-with-connection');
const ResourcesGetter = require('../../src/services/resources-getter');

const { scopeManager } = Interface;
const user = { renderingId: 1 };

const NAMES = ['a_b', 'aXb', '50%', '500', 'x!y', 'c\\d', 'cd', "it's_", 'z a_b z'];

async function setup(sequelize) {
  const Labels = sequelize.define('textLabels', {
    id: { type: INTEGER, primaryKey: true },
    name: { type: STRING },
  }, { tableName: 'text_labels', timestamps: false });

  Interface.Schemas = {
    schemas: {
      textLabels: {
        name: 'textLabels',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [{ field: 'id', type: 'Number' }, { field: 'name', type: 'String' }],
      },
    },
  };

  await Labels.sync({ force: true });
  await Labels.bulkCreate(NAMES.map((name, index) => ({ id: index + 1, name })));
  return Labels;
}

const CASES = [
  ['contains', 'a_b', ['a_b', 'z a_b z']],
  ['starts_with', 'a_', ['a_b']],
  ['ends_with', '0%', ['50%']],
  ['contains', 'c\\d', ['c\\d']],
  ['contains', '!', ['x!y']],
  ['contains', "'s_", ["it's_"]],
  ['not_contains', '_', ['aXb', '50%', '500', 'x!y', 'c\\d', 'cd']],
];

Object.values(databases).forEach((connectionManager) => {
  describe(`integration > text operators on ${connectionManager.getDialect()}`, () => {
    const list = async (condition, scope) => {
      jest.spyOn(scopeManager, 'scopeAppliesToRelatedRecords').mockResolvedValue(false);
      jest.spyOn(scopeManager, 'getScopeForUser').mockResolvedValue(scope);
      let names;
      await runWithConnection(connectionManager, async (sequelize) => {
        const model = await setup(sequelize);
        try {
          const params = {
            fields: { textLabels: 'id,name' },
            page: { number: '1', size: '30' },
            sort: 'id',
            timezone: 'Europe/Paris',
            ...(condition && { filters: JSON.stringify(condition) }),
          };
          const [records] = await new ResourcesGetter(model, null, params, user).perform();
          names = records.map(({ name }) => name);
        } finally {
          await model.drop();
        }
      });
      return names;
    };

    it.each(CASES)('should match literally a filter "%s %s"', async (operator, value, expected) => {
      expect.assertions(1);
      expect(await list({ field: 'name', operator, value }, null)).toStrictEqual(expected);
    });

    it.each(CASES)('should match literally a scope "%s %s"', async (operator, value, expected) => {
      expect.assertions(1);
      expect(await list(null, { field: 'name', operator, value })).toStrictEqual(expected);
    });
  });
});
