const Interface = require('forest-express');
const { STRING, INTEGER } = require('sequelize');
const databases = require('../databases');
const runWithConnection = require('../helpers/run-with-connection');
const ResourcesGetter = require('../../src/services/resources-getter');

const { scopeManager } = Interface;
const END_USER_ID = '{{currentUser.tags.endUser.id}}';
const ORDERS = [
  { id: 1, customerId: 'a_b' },
  { id: 2, customerId: 'aXb' },
  { id: 3, customerId: 'a_b' },
  { id: 4, customerId: 'other' },
];

async function setup(sequelize) {
  const Orders = sequelize.define('endUserOrders', {
    id: { type: INTEGER, primaryKey: true },
    customerId: { type: STRING },
  }, { tableName: 'end_user_orders', timestamps: false });

  Interface.Schemas = {
    schemas: {
      endUserOrders: {
        name: 'endUserOrders',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [{ field: 'id', type: 'Number' }, { field: 'customerId', type: 'String' }],
      },
    },
  };

  await Orders.sync({ force: true });
  await Orders.bulkCreate(ORDERS);
  return Orders;
}

function serveScope(operator) {
  const { renderingPermissionService } = scopeManager.forestAdminClient;
  const server = renderingPermissionService.forestAdminServerInterface;
  jest.spyOn(server, 'getUsers').mockResolvedValue([
    { id: 1, roleId: 1, tags: { 'endUser.id': 'other' } },
  ]);
  jest.spyOn(server, 'getRenderingPermissions').mockResolvedValue({
    team: { id: 1, name: 'Support' },
    stats: [],
    collections: {
      endUserOrders: {
        scope: { field: 'customerId', operator, value: END_USER_ID },
        segments: [],
      },
    },
  });
  scopeManager.forestAdminClient.markScopesAsUpdated(1);
}

Object.values(databases).forEach((connectionManager) => {
  describe(`integration > scopes naming an end user on ${connectionManager.getDialect()}`, () => {
    const listIds = async (operator, tags) => {
      serveScope(operator);
      let ids;
      await runWithConnection(connectionManager, async (sequelize) => {
        const model = await setup(sequelize);
        try {
          const params = {
            fields: { endUserOrders: 'id,customerId' },
            page: { number: '1', size: '30' },
            sort: 'id',
            timezone: 'Europe/Paris',
          };
          const user = { id: 1, renderingId: 1, tags };
          const [records] = await new ResourcesGetter(model, null, params, user).perform();
          ids = records.map(({ id }) => id);
        } finally {
          await model.drop();
        }
      });
      return ids;
    };

    it.each(['equal', 'contains', 'starts_with', 'ends_with'])(
      'should return only the records of the end user of the token with "%s"',
      async (operator) => {
        expect.assertions(1);
        const tags = [{ key: 'endUser.id', value: 'a_b' }];
        expect(await listIds(operator, tags)).toStrictEqual([1, 3]);
      },
    );

    it.each(['equal', 'contains', 'not_contains'])(
      'should return no record with "%s" when the token names no end user',
      async (operator) => {
        expect.assertions(1);
        expect(await listIds(operator, [])).toStrictEqual([]);
      },
    );
  });
});
