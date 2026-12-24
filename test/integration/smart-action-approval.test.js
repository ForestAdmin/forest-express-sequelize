// `liana.init` only takes effect once per process, so the tests share one setup.
/* eslint-disable jest/no-hooks */
const Interface = require('forest-express');
const ipWhitelist = require('forest-express/dist/services/ip-whitelist');
const Sequelize = require('sequelize');
const databases = require('../databases');
const liana = require('../../src');
const runMiddlewares = require('../helpers/run-middlewares');

const CALLER_ROLE = 1;
const APPROVER_ROLE = 2;

const targets = Object.entries(databases).map(([key, connectionManager]) => ({
  connectionManager,
  dialect: connectionManager.getDialect(),
  collection: `${key}ApprovalOrders`,
}));

const byCollection = (value) => Object.fromEntries(
  targets.map(({ collection }) => [collection, value]),
);

const access = { roles: [CALLER_ROLE] };
const collectionPermissions = {
  collection: {
    browseEnabled: access,
    readEnabled: access,
    editEnabled: access,
    addEnabled: access,
    deleteEnabled: access,
    exportEnabled: access,
  },
  actions: {
    Refund: {
      triggerEnabled: access,
      triggerConditions: [],
      approvalRequired: access,
      approvalRequiredConditions: [],
      userApprovalEnabled: { roles: [APPROVER_ROLE] },
      userApprovalConditions: [],
      selfApprovalEnabled: { roles: [] },
    },
  },
};

describe('integration > a smart action that requires an approval', () => {
  const models = [];

  beforeAll(async () => {
    const { forestAdminClient } = Interface.scopeManager;
    const server = forestAdminClient.renderingPermissionService.forestAdminServerInterface;
    jest.spyOn(server, 'getUsers').mockResolvedValue([{ id: 1, roleId: CALLER_ROLE, tags: {} }]);
    jest.spyOn(server, 'getEnvironmentPermissions').mockResolvedValue({
      collections: byCollection(collectionPermissions),
    });
    jest.spyOn(server, 'getRenderingPermissions').mockResolvedValue({
      team: { id: 1, name: 'Support' },
      stats: [],
      collections: byCollection({
        scope: { field: 'customer', operator: 'equal', value: 'mine' },
        segments: [],
      }),
    });
    jest.spyOn(ipWhitelist, 'retrieve').mockResolvedValue();

    const connections = {};
    await Promise.all(targets.map(async ({ connectionManager, collection }) => {
      const connection = connectionManager.createConnection();
      connections[collection] = connection;
      const model = connection.define(collection, {
        id: { type: Sequelize.INTEGER, primaryKey: true },
        customer: { type: Sequelize.STRING },
      }, { tableName: 'approval_orders', timestamps: false });
      models.push(model);
      await model.sync({ force: true });
      await model.bulkCreate([{ id: 1, customer: 'mine' }, { id: 2, customer: 'other' }]);
    }));

    await liana.init({
      objectMapping: Sequelize,
      connections,
      envSecret: 'a'.repeat(64),
      authSecret: 'secret',
    });
    targets.forEach(({ collection }) => liana.collection(collection, {
      actions: [{ name: 'Refund', type: 'bulk', endpoint: `/forest/actions/${collection}/refund` }],
    }));
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await Promise.all(models.map((model) => model.drop()));
    targets.forEach(({ connectionManager }) => connectionManager.closeConnection());
  });

  describe.each(targets)('on $dialect', ({ collection }) => {
    const callAction = (ids) => runMiddlewares(
      new liana.PermissionMiddlewareCreator(collection).smartAction(),
      {
        method: 'POST',
        baseUrl: '',
        path: `/forest/actions/${collection}/refund`,
        query: { timezone: 'Europe/Paris' },
        user: { id: 1, renderingId: 1 },
        body: { data: { attributes: { collection_name: collection, ids } } },
      },
    );

    it.each([
      ['one record out of the scope', ['2']],
      ['a record in the scope and one out of it', ['1', '2']],
    ])('should answer 400 on %s', async (_, ids) => {
      expect.assertions(1);
      expect(await callAction(ids)).toStrictEqual({
        status: 400,
        body: { error: 'Smart Action: target records are out of scope' },
      });
    });

    it('should answer that an approval is required on a record in the scope', async () => {
      expect.assertions(1);
      expect(await callAction(['1'])).toStrictEqual({
        status: 403,
        body: {
          errors: [{
            status: 403,
            detail: 'This action requires to be approved.',
            name: 'CustomActionRequiresApprovalError',
            data: { roleIdsAllowedToApprove: [APPROVER_ROLE] },
          }],
        },
      });
    });
  });
});
