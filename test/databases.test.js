const Sequelize = require('sequelize');
const sequelizeFixtures = require('sequelize-fixtures');
const Interface = require('forest-express');
const { scopeManager } = require('forest-express');
const SchemaAdapter = require('../src/adapters/sequelize');
const {
  sequelizePostgres, sequelizeMySQLMin, sequelizeMySQLMax, sequelizeMariaDB,
} = require('./databases');
const PieStatGetter = require('../src/services/pie-stat-getter');
const LineStatGetter = require('../src/services/line-stat-getter');
const ValueStatGetter = require('../src/services/value-stat-getter');
const QueryOptions = require('../src/services/query-options');
const ResourcesGetter = require('../src/services/resources-getter');
const ResourcesExporter = require('../src/services/resources-exporter');
const ResourceGetter = require('../src/services/resource-getter');
const ResourceCreator = require('../src/services/resource-creator');
const ResourceUpdater = require('../src/services/resource-updater');
const BelongsToUpdater = require('../src/services/belongs-to-updater');
const ResourceRemover = require('../src/services/resource-remover');
const HasManyGetter = require('../src/services/has-many-getter');
const HasManyDissociator = require('../src/services/has-many-dissociator');
const QueryStatGetter = require('../src/services/query-stat-getter');
const { redactCopies } = require('../src/services/related-record-scopes');

const baseParams = { timezone: 'Europe/Paris' };
const user = { renderingId: 1 };

// No server answers here: these tests run with no scope applying to related records.
jest.spyOn(scopeManager, 'scopeAppliesToRelatedRecords').mockResolvedValue(false);

[
  sequelizePostgres,
  sequelizeMySQLMin,
  sequelizeMySQLMax,
  sequelizeMariaDB,
].forEach((connectionManager) => {
  function initializeSequelize() {
    const sequelize = connectionManager.createConnection();
    const models = {};
    const options = { Sequelize, connections: { sequelize } };

    models.user = sequelize.define('user', {
      primaryId: {
        type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true,
      },
      email: { type: Sequelize.STRING, unique: true, validate: { isEmail: true } },
      emailValid: { type: Sequelize.BOOLEAN },
      firstName: { type: Sequelize.STRING },
      lastName: { type: Sequelize.STRING, validate: { len: [0, 50] } },
      username: { type: Sequelize.STRING },
      password: { type: Sequelize.STRING },
      createdAt: { type: Sequelize.DATE },
      updatedAt: { type: Sequelize.DATE },
      resetPasswordToken: { type: Sequelize.STRING },
      uuid: { type: Sequelize.UUID },
      age: { type: Sequelize.INTEGER },
    });

    models.member = sequelize.define('member', {
      name: { type: Sequelize.STRING },
    });

    models.membership = sequelize.define('membership', {
      type: { type: Sequelize.STRING },
      memberId: { type: Sequelize.INTEGER },
    });

    models.friend = sequelize.define('friend', {
      name: { type: Sequelize.STRING },
      memberId: { type: Sequelize.INTEGER },
    });

    models.bird = sequelize.define('bird', {
      id: { type: Sequelize.BIGINT, primaryKey: true },
      createdAt: { type: Sequelize.DATE },
      updatedAt: { type: Sequelize.DATE },
      name: { type: Sequelize.STRING, allowNull: false },
    });

    models.bike = sequelize.define('bike', {
      id: { type: Sequelize.UUID, primaryKey: true, defaultValue: Sequelize.UUIDV4 },
      createdAt: { type: Sequelize.DATE },
      updatedAt: { type: Sequelize.DATE },
      name: { type: Sequelize.STRING, allowNull: false },
    });

    models.georegion = sequelize.define('georegion', {
      isocode: { type: Sequelize.STRING, primaryKey: true },
      nameEnglish: { type: Sequelize.STRING, allowNull: false },
      nameFrench: { type: Sequelize.STRING, allowNull: false },
    });

    models.address = sequelize.define('address', {
      line: { type: Sequelize.STRING },
      zipCode: { type: Sequelize.STRING },
      city: { type: Sequelize.STRING },
      country: { type: Sequelize.STRING },
      userId: { type: Sequelize.INTEGER },
      archivedAt: { type: Sequelize.DATE },
    });

    models.addressWithUserAlias = sequelize.define('addressWithUserAlias', {
      line: { type: Sequelize.STRING },
      zipCode: { type: Sequelize.STRING },
      city: { type: Sequelize.STRING },
      country: { type: Sequelize.STRING },
      userId: { type: Sequelize.INTEGER },
    });

    models.team = sequelize.define('team', {
      name: { type: Sequelize.STRING },
    });

    models.userTeam = sequelize.define('userTeam', {
      userId: { type: Sequelize.INTEGER },
      teamId: { type: Sequelize.INTEGER },
    });

    models.log = sequelize.define('log', {
      code: { type: Sequelize.STRING, primaryKey: true },
      trace: { type: Sequelize.STRING, primaryKey: true },
      stack: { type: Sequelize.STRING },
    });

    models.order = sequelize.define('order', {
      amount: { type: Sequelize.INTEGER },
      comment: { type: Sequelize.STRING },
      giftMessage: { type: Sequelize.STRING },
    });

    models.hasBadFieldType = sequelize.define('hasBadFieldType', {
      fieldGood: { type: Sequelize.STRING },
      fieldBad: { type: Sequelize.REAL }, // NOTICE: not supported yet.
    });

    models.owner = sequelize.define('owner', {
      name: { type: Sequelize.STRING },
      ownerId: { type: Sequelize.INTEGER, allowNull: false, unique: true },
    });

    models.project = sequelize.define('project', {
      name: { type: Sequelize.STRING },
      ownerId: { type: Sequelize.INTEGER },
    });

    models.counter = sequelize.define('counter', {
      clicks: { type: Sequelize.BIGINT },
      quantity: { type: Sequelize.INTEGER },
    });

    models.customer = sequelize.define('customer', {
      name: { type: Sequelize.STRING },
    });

    models.picture = sequelize.define('picture', {
      name: { type: Sequelize.STRING },
      customerId: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
    }, {
      underscored: true,
    });

    models.car = sequelize.define('car', {
      model: { type: Sequelize.STRING },
      brand: {
        type: Sequelize.STRING,
        validate: {
          reliable(value) { if (value === 'Fiat') throw new Error('brand must be reliable.'); },
        },
      },
    });

    models.address.belongsTo(models.user, { foreignKey: 'userId' });
    models.addressWithUserAlias.belongsTo(models.user, { foreignKey: 'userId', as: 'userAlias' });
    models.user.hasMany(models.address, { foreignKey: 'userId' });
    models.team.belongsToMany(models.user, { through: 'userTeam', otherKey: 'userId' });
    models.user.belongsToMany(models.team, { through: 'userTeam', foreignKey: 'userId' });
    models.membership.belongsTo(models.member);
    models.member.hasOne(models.membership);
    models.member.hasMany(models.friend);
    models.friend.belongsTo(models.member);
    models.project.belongsTo(models.owner, {
      foreignKey: { name: 'ownerIdKey', field: 'owner_id' },
      targetKey: 'ownerId',
    });

    models.owner.hasMany(models.project, {
      foreignKey: { name: 'ownerIdKey', field: 'owner_id' },
      sourceKey: 'ownerId',
    });

    models.customer.hasOne(models.picture, {
      foreignKey: { name: 'customerIdKey', field: 'customer_id' },
      as: 'picture',
    });

    models.picture.belongsTo(models.customer, {
      foreignKey: { name: 'customerIdKey', field: 'customer_id' },
      as: 'customer',
    });

    Interface.Schemas.schemas = {
      user: {
        name: 'user',
        idField: 'primaryId',
        primaryKeys: ['primaryId'],
        isCompositePrimary: false,
        fields: [
          { field: 'primaryId', type: 'Number' },
          { field: 'email', type: 'String' },
          { field: 'emailValid', type: 'Boolean' },
          { field: 'firstName', type: 'String' },
          { field: 'lastName', type: 'String' },
          { field: 'username', type: 'String' },
          { field: 'password', type: 'String' },
          { field: 'createdAt', type: 'Date' },
          { field: 'updatedAt', type: 'Date' },
          { field: 'resetPasswordToken', type: 'String' },
          { field: 'addresses', type: ['Number'] },
          { field: 'uuid', type: 'String' },
          { field: 'fullName', isVirtual: true, type: 'String' },
          { field: 'age', type: 'Number' },
        ],
      },
      bird: {
        name: 'bird',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'String' },
          { field: 'createdAt', type: 'Date' },
          { field: 'updatedAt', type: 'Date' },
        ],
      },
      bike: {
        name: 'bike',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'String' },
          { field: 'name', type: 'String' },
          { field: 'createdAt', type: 'Date' },
          { field: 'updatedAt', type: 'Date' },
        ],
      },
      georegion: {
        name: 'georegion',
        idField: 'isocode',
        primaryKeys: ['isocode'],
        isCompositePrimary: false,
        fields: [
          { field: 'isocode', type: 'String' },
          { field: 'nameEnglish', type: 'String' },
          { field: 'nameFrench', type: 'String' },
        ],
      },
      address: {
        name: 'address',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'line', type: 'String' },
          { field: 'zipCode', type: 'String' },
          { field: 'city', type: 'String' },
          { field: 'country', type: 'String' },
          { field: 'user', type: 'Number', reference: 'user.primaryId' },
          { field: 'createdAt', type: 'Date' },
          { field: 'updatedAt', type: 'Date' },
        ],
      },
      addressWithUserAlias: {
        name: 'addressWithUserAlias',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'line', type: 'String' },
          { field: 'zipCode', type: 'String' },
          { field: 'city', type: 'String' },
          { field: 'country', type: 'String' },
          { field: 'user', type: 'Number', reference: 'userAlias.primaryId' },
          { field: 'createdAt', type: 'Date' },
          { field: 'updatedAt', type: 'Date' },
        ],
      },
      log: {
        name: 'log',
        idField: 'forestCompositePrimary',
        primaryKeys: ['code', 'trace'],
        isCompositePrimary: true,
        fields: [
          { field: 'code', type: 'String' },
          { field: 'trace', type: 'String' },
          { field: 'stack', type: 'String' },
          { field: 'createdAt', type: 'Date' },
          { field: 'updatedAt', type: 'Date' },
        ],
      },
      order: {
        name: 'order',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        searchFields: ['amount', 'comment'],
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'amount', type: 'Number' },
          { field: 'comment', type: 'String' },
          { field: 'giftMessage', type: 'String' },
        ],
      },
      team: {
        name: 'team',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'String' },
        ],
      },
      userTeam: {
        name: 'userTeam',
        idField: 'forestCompositePrimary',
        primaryKeys: ['userId', 'teamId'],
        isCompositePrimary: true,
        fields: [
          { field: 'user', type: 'Number', reference: 'user.primaryId' },
          { field: 'team', type: 'Number', reference: 'team.id' },
        ],
      },
      member: {
        name: 'member',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'String' },
        ],
      },
      membership: {
        name: 'membership',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'type', type: 'String' },
          { field: 'member', type: 'Number', reference: 'member.id' },
        ],
      },
      friend: {
        name: 'friend',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'String' },
          { field: 'member', type: 'Number', reference: 'member.id' },
        ],
      },
      owner: {
        name: 'owner',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'STRING' },
          { field: 'ownerId', type: 'Number' },
        ],
      },
      project: {
        name: 'project',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'STRING' },
          { field: 'ownerId', type: 'Number', reference: 'owner.ownerId' },
        ],
      },
      counter: {
        name: 'counter',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'clicks', type: 'Number' },
          { field: 'quantity', type: 'Number' },
        ],
      },
      customer: {
        name: 'owner',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'name', type: 'STRING' },
        ],
      },
      picture: {
        name: 'picture',
        idField: 'customerId',
        primaryKeys: ['customerId'],
        isCompositePrimary: false,
        fields: [
          { field: 'customerId', type: 'Number', reference: 'customer.id' },
          { field: 'name', type: 'STRING' },
        ],
      },
      car: {
        name: 'car',
        idField: 'id',
        primaryKeys: ['id'],
        isCompositePrimary: false,
        fields: [
          { field: 'id', type: 'Number' },
          { field: 'brand', type: 'String' },
          { field: 'model', type: 'String' },
          {
            field: 'name',
            isVirtual: true,
            type: 'String',
            get: (car) => `${car.brand} ${car.model}`,
            search: (query, search) => {
              const split = search.split(' ');
              const searchCondition = {
                [Sequelize.Op.and]: [
                  { brand: { [Sequelize.Op.like]: `%${split[0]}%` } },
                  { model: { [Sequelize.Op.like]: `%${split[1]}%` } },
                ],
              };
              query.where[Sequelize.Op.and][0][Sequelize.Op.or].push(searchCondition);
              return query;
            },
          },
        ],
        segments: [{
          name: 'only monza sp*',
          where: () => ({ model: { [Sequelize.Op.like]: '%Monza SP%' } }),
        }],
      },
    };

    return { sequelize, models, options };
  }

  describe(`dialect ${connectionManager.getDialect()}`, () => {
    describe('schema adapter', () => {
      async function initializeSchema(modelName) {
        const { models, options } = initializeSequelize();
        const schema = SchemaAdapter(models[modelName], options);
        connectionManager.closeConnection();
        return schema;
      }

      describe('on a collection with 13 fields and a few validations', () => {
        it('should generate a schema', async () => {
          expect.assertions(1);
          const schema = await initializeSchema('user');
          expect(schema).not.toBeNull();
        });

        it('should define an idField', async () => {
          expect.assertions(3);
          const schema = await initializeSchema('user');
          expect(schema.idField).toStrictEqual('primaryId');
          expect(schema.primaryKeys).toHaveLength(1);
          expect(schema.primaryKeys[0]).toStrictEqual('primaryId');
        });

        it('should not detect a composite primary key', async () => {
          expect.assertions(1);
          const schema = await initializeSchema('user');
          expect(schema.isCompositePrimary).toStrictEqual(false);
        });

        it('should detect 14 fields with a type', async () => {
          expect.assertions(15);
          const schema = await initializeSchema('user');
          expect(schema.fields).toHaveLength(14);
          expect(schema.fields[0].type).toStrictEqual('Number');
          expect(schema.fields[1].type).toStrictEqual('String');
          expect(schema.fields[2].type).toStrictEqual('Boolean');
          expect(schema.fields[3].type).toStrictEqual('String');
          expect(schema.fields[4].type).toStrictEqual('String');
          expect(schema.fields[5].type).toStrictEqual('String');
          expect(schema.fields[6].type).toStrictEqual('String');
          expect(schema.fields[7].type).toStrictEqual('Date');
          expect(schema.fields[8].type).toStrictEqual('Date');
          expect(schema.fields[9].type).toStrictEqual('String');
          expect(schema.fields[10].type).toStrictEqual('Uuid');
          expect(schema.fields[11].type).toStrictEqual('Number');
          expect(schema.fields[12].type[0]).toStrictEqual('Number');
          expect(schema.fields[13].type[0]).toStrictEqual('Number');
        });

        it('should setup validations', async () => {
          expect.assertions(5);
          const schema = await initializeSchema('user');
          expect(schema.fields[4].validations).toHaveLength(2);
          expect(schema.fields[4].validations[0].type).toStrictEqual('is longer than');
          expect(schema.fields[4].validations[0].value).toStrictEqual(0);
          expect(schema.fields[4].validations[1].type).toStrictEqual('is shorter than');
          expect(schema.fields[4].validations[1].value).toStrictEqual(50);
        });
      });

      describe('on a simple collection with a fields with a bad type', () => {
        it('should generate a schema', async () => {
          expect.assertions(1);
          const schema = await initializeSchema('hasBadFieldType');
          expect(schema).not.toBeNull();
        });

        it('should detect 4 fields with a type', async () => {
          expect.assertions(5);
          const schema = await initializeSchema('hasBadFieldType');
          expect(schema.fields).toHaveLength(4);
          expect(schema.fields[0].type).toStrictEqual('Number');
          expect(schema.fields[1].type).toStrictEqual('String');
          expect(schema.fields[2].type).toStrictEqual('Date');
          expect(schema.fields[3].type).toStrictEqual('Date');
        });
      });
    });

    describe('stats > pie stat getter', () => {
      async function initializeDatabase() {
        const { sequelize, models, options } = initializeSequelize();
        await sequelize.sync({ force: true });
        await sequelizeFixtures.loadFile(
          'test/fixtures/db.json',
          models,
          { log: () => { } },
        );
        return { models, options, user };
      }

      describe('a simple pie chart', () => {
        describe('on an empty users table', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models, options } = await initializeDatabase();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            try {
              const stat = await new PieStatGetter(models.user, {
                ...baseParams,
                type: 'Pie',
                sourceCollectionName: 'user',
                groupByFieldName: 'firstName',
                aggregator: 'Count',
                timeRange: null,
                filter: null,
              }, options, user).perform();
              expect(stat.value).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a group by on a belongsTo association using an alias', () => {
          it('should respond correct data', async () => {
            expect.assertions(1);
            const { models, options } = await initializeDatabase();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            try {
              const stat = await new PieStatGetter(models.addressWithUserAlias, {
                ...baseParams,
                type: 'Pie',
                sourceCollectionName: 'addressWithUserAlias',
                groupByFieldName: 'userAlias:primaryId',
                aggregator: 'Count',
                timeRange: null,
                filter: null,
              }, options, user).perform();
              expect(stat.value).toBeEmpty();
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });
    });

    describe('stats > line stat getter', () => {
      describe('a simple line chart per day on an empty users table', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const stat = await new LineStatGetter(models.user, {
              ...baseParams,
              type: 'Line',
              sourceCollectionName: 'user',
              groupByFieldName: 'createdAt',
              aggregator: 'Count',
              timeRange: 'Day',
              filter: null,
            }, options, user).perform();
            expect(stat.value).toHaveLength(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('a simple line chart per week on an empty users table', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const stat = await new LineStatGetter(models.user, {
              ...baseParams,
              type: 'Line',
              sourceCollectionName: 'user',
              groupByFieldName: 'createdAt',
              aggregator: 'Count',
              timeRange: 'Week',
              filter: null,
            }, options, user).perform();
            expect(stat.value).toHaveLength(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('a simple line chart per month on an empty users table', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const stat = await new LineStatGetter(models.user, {
              ...baseParams,
              type: 'Line',
              sourceCollectionName: 'user',
              groupByFieldName: 'createdAt',
              aggregator: 'Count',
              timeRange: 'Month',
              filter: null,
            }, options, user).perform();
            expect(stat.value).toHaveLength(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('a simple line chart per year on an empty users table', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const stat = await new LineStatGetter(models.user, {
              ...baseParams,
              type: 'Line',
              sourceCollectionName: 'user',
              groupByFieldName: 'createdAt',
              aggregator: 'Count',
              timeRange: 'Year',
              filter: null,
            }, options, user).perform();
            expect(stat.value).toHaveLength(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('a line chart per day in each time zone the front sends', () => {
        ['Europe/Paris', 'America/New_York', 'UTC', 'Etc/GMT+2'].forEach((timezone) => {
          it(`should return a single daily point with the ${timezone} time zone`, async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            try {
              const stat = await new LineStatGetter(models.user, {
                timezone,
                type: 'Line',
                sourceCollectionName: 'user',
                groupByFieldName: 'createdAt',
                aggregator: 'Count',
                timeRange: 'Day',
                filter: null,
              }, options, user).perform();
              expect(stat.value).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      if (connectionManager === sequelizePostgres) {
        describe('a line chart with an unknown timezone', () => {
          it('should be refused with a bad request error', async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            try {
              await expect(new LineStatGetter(models.user, {
                timezone: 'Europe/Atlantis',
                type: 'Line',
                sourceCollectionName: 'user',
                groupByFieldName: 'createdAt',
                aggregator: 'Count',
                timeRange: 'Day',
                filter: null,
              }, options, user).perform()).rejects.toMatchObject({
                name: 'BadRequestError',
                status: 400,
              });
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      } else {
        describe('a line chart without timezone', () => {
          it('should still return the points', async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            try {
              const stat = await new LineStatGetter(models.user, {
                type: 'Line',
                sourceCollectionName: 'user',
                groupByFieldName: 'createdAt',
                aggregator: 'Count',
                timeRange: 'Day',
                filter: null,
              }, options, user).perform();
              expect(stat.value).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      }

      describe('chart with a filter', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const stat = await new LineStatGetter(models.address, {
              ...baseParams,
              type: 'Line',
              sourceCollectionName: 'address',
              groupByFieldName: 'createdAt',
              aggregator: 'Count',
              timeRange: 'Year',
              filter: { field: 'user:primaryId', operator: 'equal', value: 100 },
            }, options, user).perform();
            expect(stat.value).toHaveLength(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('stats > value stat getter', () => {
      it('should give correct answer without filters', async () => {
        expect.assertions(1);
        const { models, options } = initializeSequelize();
        const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

        try {
          const stat = await new ValueStatGetter(models.user, {
            ...baseParams,
            type: 'Value',
            aggregator: 'Sum',
            aggregateFieldName: 'primaryId',
          }, options, user).perform();

          expect(stat.value).toStrictEqual({ countCurrent: 305, countPrevious: undefined });
        } finally {
          spy.mockRestore();
          connectionManager.closeConnection();
        }
      });

      it('should give correct answer and previous value', async () => {
        expect.assertions(1);
        const { models, options } = initializeSequelize();
        const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

        try {
          const stat = await new ValueStatGetter(models.user, {
            ...baseParams,
            type: 'Value',
            aggregator: 'Sum',
            aggregateFieldName: 'primaryId',
            filter: '{"field":"createdAt","operator":"previous_month_to_date","value":null}',
          }, options, user).perform();

          expect(stat.value).toStrictEqual({ countCurrent: 305, countPrevious: 0 });
        } finally {
          spy.mockRestore();
          connectionManager.closeConnection();
        }
      });

      it('should give correct answer and previous value with filters', async () => {
        expect.assertions(1);
        const { models, options } = initializeSequelize();
        const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

        try {
          const stat = await new ValueStatGetter(models.user, {
            ...baseParams,
            type: 'Value',
            aggregator: 'Sum',
            aggregateFieldName: 'primaryId',
            filter: JSON.stringify({
              aggregator: 'and',
              conditions: [
                { field: 'createdAt', operator: 'previous_month_to_date', value: null },
                { field: 'primaryId', operator: 'greater_than', value: 100 },
              ],
            }),
          }, options, user).perform();

          expect(stat.value).toStrictEqual({ countCurrent: 205, countPrevious: 0 });
        } finally {
          spy.mockRestore();
          connectionManager.closeConnection();
        }
      });

      it('should give correct answer with filter on related data', async () => {
        expect.assertions(1);
        const { models, options } = initializeSequelize();
        const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

        try {
          const stat = await new ValueStatGetter(models.address, {
            ...baseParams,
            type: 'Value',
            aggregator: 'Count',
            filter: { field: 'user:primaryId', operator: 'greater_than', value: 0 },
          }, options, user).perform();

          expect(stat.value).toStrictEqual({ countCurrent: 4, countPrevious: undefined });
        } finally {
          spy.mockRestore();
          connectionManager.closeConnection();
        }
      });
    });

    describe('stats > query stat getter', () => {
      it('should give correct answer with recordId filtering', async () => {
        expect.assertions(2);
        const { options } = initializeSequelize();

        try {
          const contextVariables = { recordId: 102 };
          // eslint-disable-next-line jest/no-if
          const escapeQuote = connectionManager === sequelizePostgres ? '"' : '`';
          const stat = await new QueryStatGetter({
            contextVariables,
            query: `SELECT count(*) as value FROM ${escapeQuote}users${escapeQuote} WHERE ${escapeQuote}primaryId${escapeQuote} != ?`,
          }, options).perform();

          expect(stat).toHaveLength(1);
          expect(`${stat[0].value}`).toStrictEqual('2');
        } finally {
          connectionManager.closeConnection();
        }
      });
    });

    describe('resources > resources creator', () => {
      describe('create a record on a simple collection', () => {
        it('should create a record', async () => {
          expect.assertions(4);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const result = await new ResourceCreator(models.user, baseParams, {
              primaryId: '1',
              email: 'jack@forestadmin.com',
              firstName: 'Jack',
              lastName: 'Lumberjack',
              username: 'Jacouille',
              password: 'bonpoissonnet',
              teams: [],
            }, user).perform();
            expect(result.primaryId).toStrictEqual(1);
            expect(result.firstName).toStrictEqual('Jack');
            expect(result.username).toStrictEqual('Jacouille');

            const newUser = await models.user.findOne({ where: { email: 'jack@forestadmin.com' } });
            expect(newUser).not.toBeNull();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('create a record on a collection with a foreign key non pointing to a primary key', () => {
        it('should create a record', async () => {
          expect.assertions(6);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.owner, baseParams, {
              id: 1,
              name: 'foo',
              ownerId: 3,
            }, user).perform();
            const result = await new ResourceCreator(models.project, baseParams, {
              id: 1,
              name: 'bar',
              owner: 1,
            }, user).perform();

            expect(result.id).toStrictEqual(1);
            expect(result.name).toStrictEqual('bar');
            expect(result.ownerIdKey).toStrictEqual(3);

            const project = await models.project.findOne({ where: { name: 'bar' }, include: { model: models.owner, as: 'owner' } });
            expect(project).not.toBeNull();
            expect(project.owner.id).toStrictEqual(1);
            expect(project.owner.ownerId).toStrictEqual(3);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should not create a record', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.owner, baseParams, {
              id: 2,
              name: 'foo',
              ownerId: 4,
            }, user).perform();
            await expect(new ResourceCreator(models.project, baseParams, {
              id: 1,
              name: 'bar',
              owner: 4,
            }, user).perform()).rejects.toThrow(Error('related owner with pk 4 does not exist.'));
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('create a record on a collection with a foreign key which is a primary key', () => {
        it('should create a record', async () => {
          expect.assertions(6);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.customer, baseParams, {
              id: 1,
              name: 'foo',
            }, user).perform();
            const result = await new ResourceCreator(models.picture, baseParams, {
              name: 'bar',
              customer: 1,
            }, user).perform();

            expect(result.customerId).toStrictEqual(1);
            expect(result.customerIdKey).toStrictEqual(1);
            expect(result.name).toStrictEqual('bar');

            const picture = await models.picture.findOne({ where: { name: 'bar' }, include: { model: models.customer, as: 'customer' } });
            expect(picture).not.toBeNull();
            expect(picture.customerId).toStrictEqual(1);
            expect(picture.customer.id).toStrictEqual(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('create a record on a collection with a composite primary key', () => {
        it('should create a record', async () => {
          expect.assertions(3);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const result = await new ResourceCreator(models.log, baseParams, {
              code: 'G@G#F@G@',
              trace: 'Ggg23g242@',
            }, user).perform();
            expect(result.code).toStrictEqual('G@G#F@G@');
            expect(result.trace).toStrictEqual('Ggg23g242@');

            const log = await models.log.findOne({ where: { code: 'G@G#F@G@' } });
            expect(log).not.toBeNull();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('resources > relation updater', () => {
      describe('update a record on a collection', () => {
        it('should update a record', async () => {
          expect.assertions(2);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.member, baseParams, {
              id: 1,
              name: 'foo',
            }, user).perform();
            await new ResourceCreator(models.member, baseParams, {
              id: 2,
              name: 'bar',
            }, user).perform();
            await new ResourceCreator(models.friend, baseParams, {
              id: 1,
              name: 'foo',
              memberId: 1,
            }, user).perform();
            const result = await new BelongsToUpdater(models.friend, null, null, {
              recordId: '1',
              associationName: 'member',
            }, {
              data: {
                id: '2',
                type: 'member',
              },
            }).perform();

            expect(result.id).toStrictEqual(1);
            expect(result.memberId).toStrictEqual('2');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should update a record with hasOne association', async () => {
          expect.assertions(2);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.membership, baseParams, {
              id: 1,
              type: 'basic',
              memberId: 1,
            }, user).perform();
            await new ResourceCreator(models.membership, baseParams, {
              id: 2,
              type: 'premium',
              memberId: 2,
            }, user).perform();
            await new BelongsToUpdater(models.member, null, null, {
              recordId: '1',
              associationName: 'membership',
            }, {
              data: {
                id: '2',
                type: 'membership',
              },
            }).perform();

            const member = await models.member.findOne({
              where: { id: 1 },
              include: { model: models.membership },
            });
            expect(member).not.toBeNull();
            expect(member.membership.id).toStrictEqual(2);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should not update a record', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await expect(new BelongsToUpdater(models.member, null, null, {
              recordId: '1',
              associationName: 'membership',
            }, {
              data: {
                id: '999',
                type: 'membership',
              },
            }).perform()).rejects.toThrow(Error('related membership with pk 999 does not exist.'));
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should not update a record if no data', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const result = await new BelongsToUpdater(models.member, null, null, {
              recordId: '1',
              associationName: 'membership',
            }, {}).perform();
            expect(result).toBeNull();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should update a record when removing a reference to another record', async () => {
          expect.assertions(2);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

          try {
            const newMember = await new ResourceCreator(models.member, baseParams, {
              id: 421,
              name: 'the member',
            }, user).perform();

            const newFriend = await new ResourceCreator(models.friend, baseParams, {
              id: 422,
              member: newMember,
              name: 'my friend',
            }, user).perform();

            expect(newFriend.memberId).not.toBeNull();

            const result = await new BelongsToUpdater(models.friend, null, null, {
              recordId: newFriend.id,
              associationName: 'member',
            }, { data: null }).perform();

            expect(result.memberId).toBeNull();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
      describe('update a record on a collection with a foreign key non pointing to a primary key', () => {
        it('should update a record', async () => {
          expect.assertions(2);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.owner, baseParams, {
              id: 3,
              name: 'foo3',
              ownerId: 5,
            }, user).perform();
            const result = await new BelongsToUpdater(models.project, null, null, {
              recordId: '1',
              associationName: 'owner',
            }, {
              data: {
                id: '3',
                type: 'owner',
              },
            }).perform();

            expect(result.id).toStrictEqual(1);
            expect(result.ownerIdKey).toStrictEqual(5);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should not update a record', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            await new ResourceCreator(models.owner, baseParams, {
              id: 4,
              name: 'foo4',
              ownerId: 6,
            }, user).perform();
            await expect(new BelongsToUpdater(models.project, null, null, {
              recordId: '1',
              associationName: 'owner',
            }, {
              data: {
                id: '6',
                type: 'owner',
              },
            }).perform()).rejects.toThrow(Error('related owner with pk 6 does not exist.'));
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('resources > resources getter', () => {
      describe('request on the resources getter without page size', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const params = {
              ...baseParams,
              fields: { user: 'primaryprimaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken' },
              page: { number: '1' },
            };
            await new ResourcesGetter(models.user, null, params, user).perform();
            expect(true).toStrictEqual(true);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with a page size', () => {
        it('should return the records for the specified page', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: {
              user: 'primaryprimaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken',
            },
            page: { number: '1', size: '30' },
          };
          try {
            const result = await new ResourcesGetter(models.user, null, params, user).perform();
            expect(result[0]).toHaveLength(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          try {
            const count = await new ResourcesGetter(models.user, null, baseParams).count();
            expect(count).toStrictEqual(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with several comma-separated sorts', () => {
        it('should order by each sort in turn', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { user: 'primaryId,age' },
            sort: 'age,-primaryId',
            page: { number: '1', size: '30' },
          };
          try {
            const [records] = await new ResourcesGetter(models.user, null, params, user).perform();
            const fixtureIds = records
              .map((record) => record.primaryId)
              .filter((primaryId) => [100, 102, 103].includes(primaryId));
            expect(fixtureIds).toStrictEqual([102, 103, 100]);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with a sort on the primary key', () => {
        it('should return the records for the specified page', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken' },
            sort: '-primaryId',
            page: { number: '1', size: '30' },
          };
          try {
            const result = await new ResourcesGetter(models.user, null, params, user).perform();
            expect(result[0]).toHaveLength(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

          try {
            const count = await new ResourcesGetter(models.user, null, baseParams, user).count();
            expect(count).toStrictEqual(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter', () => {
        describe('with a "string" search', () => {
          it('should return the records for the specified page', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: {
                user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken',
              },
              page: { number: '1', size: '30' },
              search: 'hello',
            };
            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toBeEmpty();
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: 'hello' };
            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(0);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "number" search', () => {
          it('should return the records for the specified page', async () => {
            expect.assertions(2);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken,age' },
              page: { number: '1', size: '30' },
              search: '10',
            };
            try {
              let result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(2);

              params.search = '0';
              result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(2);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: '10' };
            try {
              let count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(2);

              params.search = '0';
              count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should handle numbers over MAX_SAFE_INTEGER', async () => {
            expect.assertions(2);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            // HACK: sequelize-fixtures does not support BigInt in json files,
            //       so we need to update the clicks value manually
            const counter = await models.counter.findByPk(10);
            counter.clicks = BigInt('9013084467599484828'); // eslint-disable-line no-undef
            await counter.save();

            const params = {
              ...baseParams,
              fields: { counter: 'id,clicks' },
              page: { number: '1', size: '30' },
              search: '9013084467599484828',
            };
            try {
              const result = await new ResourcesGetter(
                models.counter, null, params, user,
              ).perform();
              expect(result[0]).toHaveLength(1);
              expect(result[0][0].id).toBe(10);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should handle numbers over MAX_SAFE_INTEGER even if there are fields that are not big int', async () => {
            expect.assertions(2);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            // HACK: sequelize-fixtures does not support BigInt in json files,
            //       so we need to update the clicks value manually
            const counter = await models.counter.findByPk(10);
            counter.clicks = BigInt('9013084467599484828'); // eslint-disable-line no-undef
            await counter.save();

            const params = {
              ...baseParams,
              fields: { counter: 'id,clicks,quantity' },
              page: { number: '1', size: '30' },
              search: '9013084467599484828',
            };
            try {
              const result = await new ResourcesGetter(
                models.counter, null, params, user,
              ).perform();
              expect(result[0]).toHaveLength(1);
              expect(result[0][0].id).toBe(10);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "string" search on a smart field', () => {
          it('should return the records for the specified page', async () => {
            expect.assertions(3);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { car: 'id,name' },
              page: { number: '1', size: '30' },
              search: 'Ferrari Enzo',
            };
            try {
              const result = await new ResourcesGetter(models.car, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
              expect(result[0][0].brand).toStrictEqual('Ferrari');
              expect(result[0][0].model).toStrictEqual('Enzo');
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: 'Ferrari Enzo' };
            try {
              const count = await new ResourcesGetter(models.car, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('with live query segment', () => {
        describe('with a valid query', () => {
          it('should return the records filtered by the segment', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken,age' },
              page: { number: '1', size: '30' },
              segmentQuery: "SELECT * FROM users WHERE users.email = 'richard@piedpiper.com'",
            };
            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count filtered by the segment', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              search: '10',
              segmentQuery: "SELECT * FROM users WHERE users.email = 'richard@piedpiper.com'",
            };
            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with an invalid query', () => {
          it('should raise an error on perform', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken,age' },
              page: { number: '1', size: '30' },
              segmentQuery: 'SELECT * FROM use',
            };

            try {
              await expect(new ResourcesGetter(models.user, null, params, user).perform())
                .rejects.toThrow('Invalid SQL query for this Live Query segment');
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should raise an error on count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              search: '10',
              segmentQuery: 'SELECT * FROM use',
            };
            try {
              await expect(new ResourcesGetter(models.user, null, params, user).count())
                .rejects.toThrow('Invalid SQL query for this Live Query segment');
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('with segment defined on the liana side', () => {
        it('should return the records filtered by the segment', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { car: 'id,brand,model' },
            page: { number: '1', size: '30' },
            segment: 'only monza sp*',
          };
          try {
            const result = await new ResourcesGetter(models.car, null, params, user).perform();
            expect(result[0]).toHaveLength(2);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count filtered by the segment', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { car: 'id,brand,model' },
            page: { number: '1', size: '30' },
            segment: 'only monza sp*',
          };
          try {
            const count = await new ResourcesGetter(models.car, null, params, user).count();
            expect(count).toStrictEqual(2);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with a search on a UUID primary key', () => {
        describe('with a UUID that does not exist', () => {
          it('should return 0 records for the specified page', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { bike: 'id,name' },
              page: { number: '1', size: '30' },
              search: '39a704a7-9149-448c-ac93-9c869c5af41d',
            };
            try {
              const result = await new ResourcesGetter(models.bike, null, params, user).perform();
              expect(result[0]).toBeEmpty();
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should count 0 records', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: '39a704a7-9149-448c-ac93-9c869c5af41d' };

            try {
              const count = await new ResourcesGetter(models.bike, null, params, user).count();
              expect(count).toStrictEqual(0);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a UUID that exists', () => {
          it('should return 1 record for the specified page', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { bike: 'id,name' },
              page: { number: '1', size: '30' },
              search: '1a11dc05-4e04-4d8f-958b-0a9f23a141a3',
            };
            try {
              const result = await new ResourcesGetter(models.bike, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should count 1 record', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: '1a11dc05-4e04-4d8f-958b-0a9f23a141a3' };

            try {
              const count = await new ResourcesGetter(models.bike, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('request on the resources getter with a search on a string primary key', () => {
        describe('with a string that does not matches', () => {
          it('should return 0 records for the specified page', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { country: 'isocode,nameEnglish' },
              page: { number: '1', size: '30' },
              search: 'en',
            };
            try {
              const result = await new ResourcesGetter(
                models.georegion, null, params, user,
              ).perform();
              expect(result[0]).toBeEmpty();
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should count 0 records', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: 'en' };

            try {
              const count = await new ResourcesGetter(models.georegion, null, params, user).count();
              expect(count).toStrictEqual(0);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a string that matches', () => {
          it('should return 1 record for the specified page', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...baseParams,
              fields: { georegion: 'isocode,nameEnglish' },
              page: { number: '1', size: '30' },
              search: 'es',
            };
            try {
              const result = await new ResourcesGetter(
                models.georegion, null, params, user,
              ).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should count 1 record', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...baseParams, search: 'es' };

            try {
              const count = await new ResourcesGetter(models.georegion, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('request on the resources getter with a search on a bigInt primary key', () => {
        describe('with a bigInt that does not matches', () => {
          it('should return 0 records for the specified page', async () => {
            expect.assertions(1);

            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            // HACK: sequelize-fixtures does not support BigInt in json files,
            //       so we need to update the id value manually
            await models.bird.update(
              { id: BigInt('9223372036854770000') }, // eslint-disable-line no-undef
              { where: { name: 'eagle' } },
            );

            const params = {
              ...baseParams,
              fields: { bird: 'id,name' },
              page: { number: '1', size: '30' },
              search: '9223372036854770001',
            };
            try {
              const result = await new ResourcesGetter(models.bird, null, params, user).perform();
              expect(result[0]).toBeEmpty();
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should count 0 records', async () => {
            expect.assertions(1);

            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            // HACK: sequelize-fixtures does not support BigInt in json files,
            //       so we need to update the id value manually
            await models.bird.update(
              { id: BigInt('9223372036854770000') }, // eslint-disable-line no-undef
              { where: { name: 'eagle' } },
            );

            const params = { ...baseParams, search: '9223372036854770001' };

            try {
              const count = await new ResourcesGetter(models.bird, null, params, user).count();
              expect(count).toStrictEqual(0);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a string that matches', () => {
          it('should return 1 record for the specified page', async () => {
            expect.assertions(1);

            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            // HACK: sequelize-fixtures does not support BigInt in json files,
            //       so we need to update the id value manually
            await models.bird.update(
              { id: BigInt('9223372036854770000') }, // eslint-disable-line no-undef
              { where: { name: 'eagle' } },
            );

            const params = {
              ...baseParams,
              fields: { bird: 'id,name' },
              page: { number: '1', size: '30' },
              search: '9223372036854770000',
            };
            try {
              const result = await new ResourcesGetter(models.bird, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should count 1 record', async () => {
            expect.assertions(1);

            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);

            // HACK: sequelize-fixtures does not support BigInt in json files,
            //       so we need to update the id value manually
            await models.bird.update(
              { id: BigInt('9223372036854770000') }, // eslint-disable-line no-undef
              { where: { name: 'eagle' } },
            );

            const params = { ...baseParams, search: '9223372036854770000' };
            try {
              const count = await new ResourcesGetter(models.bird, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('request on the resources getter with a search on a collection with searchFields', () => {
        it('should return the records for the specified page', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { order: 'id,amount,description,giftComment' },
            page: { number: '1', size: '30' },
            search: 'gift',
          };
          try {
            const result = await new ResourcesGetter(models.order, null, params, user).perform();
            expect(result[0]).toHaveLength(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = { ...baseParams, search: 'gift' };

          try {
            const count = await new ResourcesGetter(models.order, null, params, user).count();
            expect(count).toStrictEqual(1);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with filters conditions', () => {
        const paramsBaseList = {
          ...baseParams,
          fields: { user: 'primaryprimaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken' },
          page: { number: '1', size: '30' },
        };

        const paramsBaseCount = { ...baseParams };

        const paramsAddressList = {
          ...baseParams,
          fields: { address: 'id,city,country' },
          page: { number: '1', size: '30' },
        };

        const paramsAddressCount = { ...baseParams };

        describe('with a "is" condition on a number field', () => {
          it('should return the records for the specified page', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'primaryId', operator: 'equal', value: 100 }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'primaryId', operator: 'equal', value: 100 }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "greater than" condition on a number field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'primaryId', operator: 'greater_than', value: 101 }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'primaryId', operator: 'greater_than', value: 101 }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "less than" condition on a number field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'primaryId', operator: 'less_than', value: 104 }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(4);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'primaryId', operator: 'less_than', value: 104 }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(4);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is not" condition on a number field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'primaryId', operator: 'not_equal', value: 100 }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the records result', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'primaryId', operator: 'not_equal', value: 100 }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is null" condition on a boolean field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'emailValid', operator: 'equal', value: null }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'emailValid', operator: 'equal', value: null }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is true" condition on a boolean field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'emailValid', operator: 'equal', value: true }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'emailValid', operator: 'equal', value: true }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is false" condition on a boolean field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'emailValid', operator: 'equal', value: false }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'emailValid', operator: 'equal', value: false }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is not null" condition on a boolean field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'emailValid', operator: 'not_equal', value: null }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'emailValid', operator: 'not_equal', value: null }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is not true" condition on a boolean field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'emailValid', operator: 'not', value: true }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'emailValid', operator: 'not', value: true }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is not" condition on a string field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'email', operator: 'not_equal', value: 'richard@piedpiper.com' }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'email', operator: 'not_equal', value: 'richard@piedpiper.com' }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is not false" condition on a boolean field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'emailValid', operator: 'not', value: false }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'emailValid', operator: 'not', value: false }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "contains" condition on a string field', () => {
          it('should generate a valid SQL query for list', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'firstName', operator: 'contains', value: 'Richa' }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should generate a valid SQL query for count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'firstName', operator: 'contains', value: 'Richa' }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "not contains" condition on a string field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'username', operator: 'not_contains', value: 'hello' }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(4);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'username', operator: 'not_contains', value: 'hello' }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(4);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "starts with" condition on a string field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'email', operator: 'starts_with', value: 'dinesh@' }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'email', operator: 'starts_with', value: 'dinesh@' }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(1);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "ends with" condition on a string field', () => {
          it('should generate a valid SQL query for list', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'email', operator: 'ends_with', value: '@piedpiper.com' }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should generate a valid SQL query for count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'email', operator: 'ends_with', value: '@piedpiper.com' }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is present" condition on a string field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(4);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsAddressList,
              filters: JSON.stringify({ field: 'country', operator: 'present', value: null }),
            };

            try {
              const [records] = await new ResourcesGetter(
                models.address, null, params, user,
              ).perform();
              records.forEach((instance) => {
                expect(instance.dataValues.country).toBeDefined();
              });
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is blank" condition on a string field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsAddressList,
              filters: JSON.stringify({ field: 'country', operator: 'blank', value: null }),
            };

            try {
              const result = await new ResourcesGetter(
                models.address, null, params, user,
              ).perform();
              expect(result[0]).toHaveLength(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsAddressCount,
              filters: JSON.stringify({ field: 'country', operator: 'blank', value: null }),
            };

            try {
              const count = await new ResourcesGetter(models.address, null, params, user).count();
              expect(count).toStrictEqual(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "is blank" condition on a date field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsAddressList,
              filters: JSON.stringify({ field: 'archivedAt', operator: 'blank', value: null }),
            };

            try {
              const result = await new ResourcesGetter(
                models.address, null, params, user,
              ).perform();
              expect(result[0]).toHaveLength(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsAddressCount,
              filters: JSON.stringify({ field: 'archivedAt', operator: 'blank', value: null }),
            };

            try {
              const count = await new ResourcesGetter(models.address, null, params, user).count();
              expect(count).toStrictEqual(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "before x hours" condition on a date field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'createdAt', operator: 'before_x_hours_ago', value: 2 }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toBeEmpty();
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'createdAt', operator: 'before_x_hours_ago', value: 2 }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(0);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with a "after x hours" condition on a date field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'createdAt', operator: 'after_x_hours_ago', value: 2 }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(4);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseCount,
              filters: JSON.stringify({ field: 'createdAt', operator: 'after_x_hours_ago', value: 2 }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(4);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });


        describe('with a "in" condition on a number field', () => {
          it('should generate a valid SQL query', async () => {
            expect.assertions(1);

            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'primaryId', operator: 'in', value: [100, 101, 102] }),
            };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              // Only users with ids 100 and 102 exist in fixtures
              expect(result[0]).toHaveLength(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the records count', async () => {
            expect.assertions(1);

            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = {
              ...paramsBaseList,
              filters: JSON.stringify({ field: 'primaryId', operator: 'in', value: [100, 101, 102] }),
            };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              // Only users with ids 100 and 102 exist in fixtures
              expect(count).toStrictEqual(2);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });

        describe('with complex filters conditions', () => {
          const filters = JSON.stringify({
            aggregator: 'and',
            conditions: [{
              field: 'createdAt',
              operator: 'after_x_hours_ago',
              value: 2,
            }, {
              aggregator: 'or',
              conditions: [{
                field: 'firstName',
                operator: 'contains',
                value: 'h',
              }, {
                field: 'lastName',
                operator: 'starts_with',
                value: 'Lumb',
              }],
            }, {
              field: 'primaryId',
              operator: 'greater_than',
              value: 12,
            }],
          });

          it('should generate a valid SQL query', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...paramsBaseList, filters };

            try {
              const result = await new ResourcesGetter(models.user, null, params, user).perform();
              expect(result[0]).toHaveLength(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });

          it('should return the total records count', async () => {
            expect.assertions(1);
            const { models } = initializeSequelize();
            const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
            const params = { ...paramsBaseCount, filters };

            try {
              const count = await new ResourcesGetter(models.user, null, params, user).count();
              expect(count).toStrictEqual(3);
            } finally {
              spy.mockRestore();
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('request on the resources getter with a filter condition and search', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken' },
            page: { number: '2', size: '50' },
            filters: JSON.stringify({ field: 'username', operator: 'contains', value: 'hello' }),
            search: 'world',
          };

          try {
            const result = await new ResourcesGetter(models.user, null, params, user).perform();
            expect(result[0]).toBeEmpty();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            filters: JSON.stringify({ field: 'username', operator: 'contains', value: 'hello' }),
            search: 'world',
          };

          try {
            const count = await new ResourcesGetter(models.user, null, params, user).count();
            expect(count).toStrictEqual(0);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with an extended search with a UUID input', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { user: 'primaryId', address: 'line,zipCode,city,country,user' },
            page: { number: '1', size: '10' },
            search: '1a11dc05-4e04-4d8f-958b-0a9f23a141a3',
            searchExtended: 1,
          };

          try {
            const result = await new ResourcesGetter(models.address, null, params, user).perform();
            expect(result[0]).toHaveLength(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            search: '1a11dc05-4e04-4d8f-958b-0a9f23a141a3',
            searchExtended: 1,
          };

          try {
            const count = await new ResourcesGetter(models.address, null, params, user).count();
            expect(count).toStrictEqual(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with a filter condition, search and sort combined', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken' },
            page: { number: '2', size: '50' },
            filters: JSON.stringify({ field: 'username', operator: 'contains', value: 'hello' }),
            sort: '-primaryId',
            search: 'world',
          };

          try {
            const result = await new ResourcesGetter(models.user, null, params, user).perform();
            expect(result[0]).toBeEmpty();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            filters: JSON.stringify({ field: 'username', operator: 'contains', value: 'hello' }),
            search: 'world',
          };

          try {
            const count = await new ResourcesGetter(models.user, null, params, user).count();
            expect(count).toStrictEqual(0);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with a Live Query segment', () => {
        it('should respond with a valid result', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { user: 'primaryId,firstName,lastName,username,password,createdAt,updatedAt,resetPasswordToken' },
            page: { number: '1', size: '50' },
            sort: '-primaryId',
            segmentQuery: 'select * from users limit 2;',
          };

          try {
            const result = await new ResourcesGetter(models.user, null, params, user).perform();
            expect(result[0]).toHaveLength(2);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            segmentQuery: 'select * from users limit 2',
            timezone: 'Europe/Paris',
          };
          try {
            const count = await new ResourcesGetter(models.user, null, params, user).count();
            expect(count).toStrictEqual(2);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with a smart field', () => {
        it('should only retrieve requested fields on relations when only DB fields are used', async () => {
          expect.assertions(5);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            sort: 'id',
            fields: { address: 'user', user: 'firstName' },
            page: { number: '1' },
          };

          try {
            const result = await new ResourcesGetter(models.address, null, params).perform();
            expect(result[0]).not.toBeEmpty();
            expect(result[0][0]).toHaveProperty('user');
            expect(result[0][0].user.dataValues).toHaveProperty('firstName');
            expect(result[0][0].user.dataValues).toHaveProperty('primaryId');
            expect(result[0][0].user.dataValues).not.toHaveProperty('lastName');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should retrieve all fields on relations when a smart field is requested', async () => {
          expect.assertions(5);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            sort: 'id',
            fields: { address: 'user', user: 'fullName' },
            page: { number: '1' },
          };

          try {
            const result = await new ResourcesGetter(models.address, null, params).perform();
            expect(result[0]).not.toBeEmpty();
            expect(result[0][0]).toHaveProperty('user');
            expect(result[0][0].user.dataValues).toHaveProperty('primaryId');
            expect(result[0][0].user.dataValues).toHaveProperty('firstName');
            expect(result[0][0].user.dataValues).toHaveProperty('lastName');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the resources getter with no smart fields', () => {
        it('should only retrieve requested fields', async () => {
          expect.assertions(6);
          const { models } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            fields: { address: 'id,line,zipCode' },
            page: { number: '1' },
          };

          try {
            const result = await new ResourcesGetter(models.address, null, params).perform();
            expect(result[0]).not.toBeEmpty();
            expect(result[0][0].dataValues).toHaveProperty('id');
            expect(result[0][0].dataValues).toHaveProperty('line');
            expect(result[0][0].dataValues).toHaveProperty('zipCode');
            expect(result[0][0].dataValues).not.toHaveProperty('city');
            expect(result[0][0].dataValues).not.toHaveProperty('country');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('hasmany > has-many-getter', () => {
      describe('request on the has-many getter without sort', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models, options } = initializeSequelize();
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: {
              address: 'line,zipCode,city,country,user',
            },
            page: { number: '1', size: '20' },
            timezone: 'Europe/Paris',
          };
          try {
            const result = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).perform();
            expect(result[0]).toHaveLength(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models, options } = initializeSequelize();
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
          };
          try {
            const count = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).count();
            expect(count).toStrictEqual(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should only return the ids of the other relationships when fields are specified', async () => {
          expect.assertions(2);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models, options } = initializeSequelize();
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: {
              address: 'line,zipCode,city,country',
              user: 'primaryId',
            },
            page: { number: '1', size: '20' },
          };
          try {
            const result = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).perform();
            expect(result[0]).not.toBeEmpty();

            const firstEntry = result[0][0];
            expect(Object.keys(firstEntry.user.dataValues)).toStrictEqual(['primaryId']);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the has-many getter without relations', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models, sequelizeOptions } = initializeSequelize();
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: {
              address: 'line,zipCode,city,country',
            },
            page: { number: '1', size: '20' },
          };
          try {
            await new HasManyGetter(
              models.user,
              models.address,
              sequelizeOptions,
              params,
              user,
            )
              .perform();
            expect(true).toBeTrue();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the has-many-getter with a sort on an attribute', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models, options } = initializeSequelize();
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: {
              address: 'line,zipCode,city,country,user',
            },
            page: { number: '1', size: '20' },
            sort: 'city',
          };
          try {
            const result = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).perform();
            expect(result[0]).toHaveLength(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models, options } = initializeSequelize();
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
          };
          try {
            const count = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).count();
            expect(count).toStrictEqual(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the has-many-getter with a sort on a belongsTo', () => {
        it('should generate a valid SQL query', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: { address: 'line,zipCode,city,country,user' },
            page: { number: '1', size: '20' },
            sort: '-user.primaryId',
          };
          try {
            const result = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).perform();
            expect(result[0]).toHaveLength(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should return the total records count', async () => {
          expect.assertions(1);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = { ...baseParams, recordId: 100, associationName: 'addresses' };

          try {
            const count = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).count();
            expect(count).toStrictEqual(4);
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('request on the has-many-getter with a smart field for an association', () => {
        it('should get all fields for addresses when a smart field is requested', async () => {
          expect.assertions(4);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: { address: 'street', user: 'fullName' },
            page: { number: '1', size: '20' },
          };
          try {
            const result = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).perform();
            expect(result[0]).not.toBeEmpty();
            expect(result[0][0].user.dataValues).toHaveProperty('primaryId');
            expect(result[0][0].user.dataValues).toHaveProperty('firstName');
            expect(result[0][0].user.dataValues).toHaveProperty('lastName');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should get only requested fields on the related users', async () => {
          expect.assertions(5);
          const { models, options } = initializeSequelize();
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const params = {
            ...baseParams,
            recordId: 100,
            associationName: 'addresses',
            fields: { address: 'street', user: 'firstName' },
            page: { number: '1', size: '20' },
          };
          try {
            const result = await new HasManyGetter(
              models.user,
              models.address,
              options,
              params,
              user,
            ).perform();
            expect(result[0]).not.toBeEmpty();
            expect(result[0][0]).toHaveProperty('user');
            expect(result[0][0].user.dataValues).toHaveProperty('firstName');
            expect(result[0][0].user.dataValues).toHaveProperty('primaryId');
            expect(result[0][0].user.dataValues).not.toHaveProperty('lastName');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('request on the has-many-getter with a search parameter', () => {
      it('should return the records for the specified page', async () => {
        expect.assertions(1);
        const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
        const { models, options } = initializeSequelize();
        const params = {
          ...baseParams,
          recordId: 100,
          associationName: 'addresses',
          fields: {
            address: 'line,zipCode,city,country,user',
          },
          page: { number: '1', size: '20' },
          search: 'SF',
          sort: '-user.primaryId',
        };
        try {
          const result = await new HasManyGetter(
            models.user,
            models.address,
            options,
            params,
            user,
          ).perform();
          expect(result[0]).toHaveLength(1);
        } finally {
          spy.mockRestore();
          connectionManager.closeConnection();
        }
      });

      it('should return the total records count', async () => {
        expect.assertions(1);
        const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
        const { models, options } = initializeSequelize();
        const params = {
          ...baseParams,
          recordId: 100,
          associationName: 'addresses',
          search: 'SF',
        };
        try {
          const count = await new HasManyGetter(
            models.user,
            models.address,
            options,
            params,
            user,
          ).count();
          expect(count).toStrictEqual(1);
        } finally {
          spy.mockRestore();
          connectionManager.closeConnection();
        }
      });
    });

    describe('resources > resource-getter', () => {
      describe('get a record in a simple collection', () => {
        it('should retrieve the record', async () => {
          expect.assertions(3);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          const params = { ...baseParams, recordId: 100 };
          try {
            const record = await new ResourceGetter(models.user, params, user).perform();
            expect(record).not.toBeNull();
            expect(record.primaryId).toStrictEqual(100);
            expect(record.firstName).toStrictEqual('Richard');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('get a record in a collection with a composite primary key', () => {
        it('should retrieve the record', async () => {
          expect.assertions(2);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          const params = { ...baseParams, recordId: 'G@G#F@G@|Ggg23g242@' };
          try {
            const log = await new ResourceGetter(models.log, params, user).perform();
            expect(log).not.toBeNull();
            expect(log.forestCompositePrimary).toStrictEqual('G@G#F@G@|Ggg23g242@');
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('get a non existing record', () => {
        it('should fail', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          const params = { ...baseParams, recordId: '123123|123' };

          try {
            await expect(new ResourceGetter(models.log, params, user).perform()).toReject();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('resources > resources updater', () => {
      describe('update a record on a collection', () => {
        it('should update a record', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          try {
            const params = { ...baseParams, recordId: 102 };
            const updater = new ResourceUpdater(models.car, params, { brand: 'Volvo' }, user);
            await updater.perform();

            const car = await models.car.findOne({ where: { id: 102 } });
            expect(car.brand).toStrictEqual('Volvo');
          } finally {
            await models.car.update({ brand: 'Ferrari' }, { where: { id: 102 } });
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should reject if the record is invalid according to sequelize validation', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          try {
            const params = { ...baseParams, recordId: 102 };
            const updater = new ResourceUpdater(models.car, params, { brand: 'Fiat' }, user);
            await expect(updater.perform()).toReject();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });

        it('should reject if the record does not exists', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          try {
            const params = { ...baseParams, recordId: 666 };
            const updater = new ResourceUpdater(models.car, params, { brand: 'Volvo' }, user);
            await expect(updater.perform()).toReject();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('resources > resources-remover', () => {
      describe('remove a record in a simple collection', () => {
        it('should destroy the record', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          const params = { ...baseParams, recordId: 1 };

          try {
            await new ResourceRemover(models.user, params, user).perform();
            const record = await models.user.findOne({ where: { email: 'jack@forestadmin.com' } });
            expect(record).toBeNull();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });

      describe('remove a record in a collection with a composite primary key', () => {
        it('should destroy the record', async () => {
          expect.assertions(1);
          const spy = jest.spyOn(scopeManager, 'getScopeForUser').mockReturnValue(null);
          const { models } = initializeSequelize();
          const params = { ...baseParams, recordId: 'G@G#F@G@|Ggg23g242@' };

          try {
            await new ResourceRemover(models.log, params, user).perform();
            const log = await models.log.findOne({ where: { code: 'G@G#F@G@' } });
            expect(log).toBeNull();
          } finally {
            spy.mockRestore();
            connectionManager.closeConnection();
          }
        });
      });
    });

    describe('has-many > has-many-dissociator', () => {
      describe('dissociate', () => {
        describe('on HasMany relationship', () => {
          it('should delete the relationship of the record', async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const params = {
              recordId: '100',
              associationName: 'addresses',
            };
            const data = {
              data: [
                { id: '103', type: 'address' },
              ],
            };
            try {
              await new HasManyDissociator(
                models.user,
                models.address,
                options,
                params,
                data,
              ).perform();

              const address = await models.address.findOne({ where: { id: '103' } });
              expect(address.userId).toBeNull();
            } finally {
              connectionManager.closeConnection();
            }
          });
        });

        describe('on belongs-to-many relationship', () => {
          it('should delete the relationship of the record', async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const params = {
              recordId: '100',
              associationName: 'teams',
            };
            const data = {
              data: [
                { id: '100', type: 'team' },
              ],
            };
            try {
              await new HasManyDissociator(
                models.user,
                models.team,
                options,
                params,
                data,
              ).perform();

              const userTeam = await models.userTeam
                .findOne({ where: { userId: '100', teamId: '100' } });
              expect(userTeam).toBeNull();
            } finally {
              connectionManager.closeConnection();
            }
          });
        });
      });

      describe('delete', () => {
        describe('on has-many relationship', () => {
          it('should delete the relationship and delete the record', async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const params = {
              recordId: '100',
              associationName: 'addresses',
              delete: 'true',
            };
            const data = {
              data: [
                { id: '103', type: 'address' },
              ],
            };
            try {
              await new HasManyDissociator(
                models.user,
                models.address,
                options,
                params,
                data,
              ).perform();

              const address = await models.address.findOne({ where: { id: '103' } });
              expect(address).toBeNull();
            } finally {
              connectionManager.closeConnection();
            }
          });
        });

        describe('on belongs-to-many relationship', () => {
          it('should delete the relationship and delete the record', async () => {
            expect.assertions(1);
            const { models, options } = initializeSequelize();
            const params = {
              recordId: '100',
              associationName: 'teams',
              delete: 'true',
            };
            const data = {
              data: [
                { id: '100', type: 'team' },
              ],
            };
            try {
              await new HasManyDissociator(
                models.user,
                models.team,
                options,
                params,
                data,
              ).perform();

              const userTeam = await models.userTeam
                .findOne({ where: { userId: '100', teamId: '100' } });
              expect(userTeam).toBeNull();
            } finally {
              connectionManager.closeConnection();
            }
          });
        });
      });
    });

    describe('scopes applying to related records', () => {
      // The user scope keeps user 100 only: users 200 and 201 are hidden from addresses.
      const userScope = { field: 'primaryId', operator: 'equal', value: 100 };
      const listParams = {
        ...baseParams,
        fields: { address: 'id,city,user', user: 'firstName' },
        page: { number: '1', size: '30' },
      };
      const ids = (records) => records.map((record) => Number(record.id));
      const firstNameIs = (value) => ({ field: 'user:firstName', operator: 'equal', value });
      const byFirstName = (value) => JSON.stringify(firstNameIs(value));

      // Each test runs with the scopes given, those of the flagged collections applying to related
      // records, and restores them after.
      async function withRelatedScopes(run, scopes = { user: userScope }, flagged = ['user']) {
        const scopeSpy = jest.spyOn(scopeManager, 'getScopeForUser')
          .mockImplementation(async (_user, name) => scopes[name] ?? null);
        scopeManager.scopeAppliesToRelatedRecords
          .mockImplementation(async (_user, name) => flagged.includes(name));

        try {
          const { sequelize, models, options } = initializeSequelize();
          await sequelize.sync({ force: true });
          await sequelizeFixtures.loadFile('test/fixtures/db.json', models, { log: () => { } });
          await models.user.bulkCreate([
            { primaryId: 200, firstName: 'Abe' },
            { primaryId: 201, firstName: 'Zed' },
          ]);
          await models.address.bulkCreate([
            { id: 210, city: 'Lyon', userId: 200 },
            { id: 211, city: 'Nice', userId: 201 },
          ]);
          await run({ models, options });
        } finally {
          scopeSpy.mockRestore();
          scopeManager.scopeAppliesToRelatedRecords.mockResolvedValue(false);
          connectionManager.closeConnection();
        }
      }

      it('does not list nor count a record by a hidden related value', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const params = { ...listParams, filters: byFirstName('Zed') };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();
        const count = await new ResourcesGetter(models.address, null, params, user).count();

        expect(ids(records)).toStrictEqual([]);
        expect(count).toBe(0);
      }));

      it('lists and counts a record whose related record is hidden as having a blank one', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const params = {
          ...listParams,
          filters: JSON.stringify({ field: 'user:firstName', operator: 'blank', value: null }),
        };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();
        const count = await new ResourcesGetter(models.address, null, params, user).count();

        expect(ids(records).sort()).toStrictEqual([104, 210, 211]);
        expect(count).toBe(3);
      }));

      it.each(['user.firstName', '-user.firstName'])('sorts records whose related record is hidden with the empty ones on %s', (sort) => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const params = { ...listParams, sort };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();
        const emptyPositions = ids(records)
          .map((id, position) => ([104, 210, 211].includes(id) ? position : null))
          .filter((position) => position !== null);

        // Contiguous: the hidden names do not order them among the visible ones.
        expect(emptyPositions[2] - emptyPositions[0]).toBe(2);
      }));

      it('does not match a hidden related value in an extended search', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const params = { ...listParams, search: 'Zed', searchExtended: '1' };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();

        expect(ids(records)).toStrictEqual([]);
      }));

      it.each(['model', 'association', 'name', 'unscoped model'])('does not match a hidden related value through a smart field search including the relation by %s', (form) => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        // A smart field searching through the relation, its include naming no alias.
        const includes = {
          model: { model: models.user },
          association: { association: 'user' },
          name: 'user',
          'unscoped model': models.user.unscoped(),
        };
        Interface.Schemas.schemas.address.fields.push({
          field: 'owner',
          type: 'String',
          isVirtual: true,
          search(query, search) {
            query.include.push(includes[form]);
            query.where[Sequelize.Op.and][0][Sequelize.Op.or].push({ '$user.firstName$': search });
          },
        });
        const params = { ...baseParams, fields: { address: 'id,city' }, search: 'Zed' };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();

        expect(ids(records)).toStrictEqual([]);
      }));

      it('keeps filtering rows by the condition of a smart field search include on a hidden relation', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        // A smart field search keeping the addresses of Hendricks users.
        Interface.Schemas.schemas.address.fields.push({
          field: 'owner',
          type: 'String',
          isVirtual: true,
          search(query) {
            query.include.push({ model: models.user, where: { lastName: 'Hendricks' } });
          },
        });
        const params = { ...baseParams, fields: { address: 'id,city' }, search: 'London' };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();

        expect(ids(records)).toStrictEqual([103]);
      }));

      it('keeps a smart field search include on a hidden relation required when it asks to be', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        // A smart field search keeping the addresses that have a user.
        Interface.Schemas.schemas.address.fields.push({
          field: 'owner',
          type: 'String',
          isVirtual: true,
          search(query) {
            query.include.push({ model: models.user, required: true });
          },
        });
        const params = { ...baseParams, fields: { address: 'id,city' }, search: 'Lyon' };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();

        expect(ids(records)).toStrictEqual([]);
      }));

      describe('for code calling the getter itself', () => {
        const asStored = { redactRelatedRecords: false };
        const list = async (model, params) => {
          const getter = new ResourcesGetter(model, null, params, user, asStored);
          const [records] = await getter.perform();
          return records;
        };

        it.each([['Zed', []], ['Richard', [100, 101, 102, 103]]])('filters on the related value %s as the relation is served', (name, expected) => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const records = await list(models.address, { ...listParams, filters: byFirstName(name) });
          expect(ids(records).sort()).toStrictEqual(expected);
        }));

        it.each([['Zed', []], ['Richard', [100, 101, 102, 103]]])('matches the related value %s in an extended search as the relation is served', (search, expected) => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const params = { ...baseParams, search, searchExtended: '1' };
          const records = await list(models.address, params);
          expect(ids(records).sort()).toStrictEqual(expected);
        }));

        it('sorts as the relation is served and reads the related records as stored', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const served = new ResourcesGetter(models.address, null, { ...listParams, sort: '-user.firstName,id' }, user);
          const [servedRecords] = await served.perform();

          const records = await list(models.address, { ...listParams, sort: '-user.firstName,id' });

          expect(ids(records)).toStrictEqual(ids(servedRecords));
          expect(records.filter(({ id }) => id >= 210).map((record) => [
            Number(record.id), record.user.firstName, record.get({ plain: true }).user.firstName,
          ])).toStrictEqual([[210, 'Abe', 'Abe'], [211, 'Zed', 'Zed']]);
        }));

        it('reads every field of the related records when sorting on their key', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          // A smart field makes the relation load whole, as a collection's own one would.
          const { fields } = Interface.Schemas.schemas.user;
          fields.push({
            field: 'label', type: 'String', isVirtual: true, get: ({ firstName }) => firstName,
          });

          try {
            const records = await list(models.address, {
              ...baseParams, fields: { address: 'id,user', user: 'label' }, sort: 'userId,id',
            });
            expect(records.filter(({ id }) => id >= 210).map((record) => record.user.firstName))
              .toStrictEqual(['Abe', 'Zed']);
          } finally {
            fields.pop();
          }
        }));

        it('reads the related records of soft-deleted rows a segment lists', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const { sequelize } = models.address;
          const ticket = sequelize.define('ticket', { title: Sequelize.STRING }, {
            timestamps: true, paranoid: true, scopes: { all: { paranoid: false } },
          });
          ticket.belongsTo(models.user, { as: 'user', foreignKey: 'userId' });
          const { schemas } = Interface.Schemas;
          schemas.ticket = {
            ...schemas.address,
            name: 'ticket',
            segments: [{ name: 'All', scope: 'all' }],
            fields: [
              { field: 'id', type: 'Number', columnName: 'id' },
              { field: 'title', type: 'String', columnName: 'title' },
              { field: 'user', type: 'Number', reference: 'user.primaryId' },
            ],
          };

          try {
            await ticket.sync({ force: true });
            await ticket.create({ id: 1, title: 'open', userId: 201 });
            await ticket.create({ id: 2, title: 'removed', userId: 201 });
            await ticket.destroy({ where: { id: 2 } });

            const records = await list(ticket, {
              ...baseParams, segment: 'All', sort: 'id', fields: { ticket: 'id,title,user', user: 'firstName' },
            });

            expect(records.map(({ title, user: holder }) => [title, holder?.firstName]))
              .toStrictEqual([['open', 'Zed'], ['removed', 'Zed']]);
          } finally {
            delete schemas.ticket;
            await ticket.drop();
          }
        }));

        it('reads as stored the relation a smart field search joins with its own condition', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const { Op } = Sequelize;
          const { fields } = Interface.Schemas.schemas.address;
          fields.push({
            field: 'holder',
            type: 'String',
            isVirtual: true,
            get: () => null,
            search: (query) => {
              query.include.push({
                model: models.user, as: 'user', required: false, where: { [Op.or]: [{ firstName: 'Richard' }, { firstName: null }] },
              });
              return query;
            },
          });

          try {
            const records = await list(models.address, {
              ...baseParams, fields: { address: 'id,city,holder' }, search: 'Nice', sort: 'id',
            });
            expect(records.map((record) => [Number(record.id), record.user?.firstName]))
              .toStrictEqual([[211, 'Zed']]);
          } finally {
            fields.pop();
          }
        }));

        it('saves a record back with its link', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const records = await list(models.address, listParams);
          const record = records.find(({ id }) => Number(id) === 211);

          record.city = 'Paris';
          await record.save();

          const { city, userId } = await models.address.findByPk(211);
          expect([city, userId]).toStrictEqual(['Paris', 201]);
        }));

        it('filters and reads as stored when the scope does not apply to related records', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const records = await list(models.address, { ...listParams, filters: byFirstName('Zed') });
          expect(ids(records)).toStrictEqual([211]);
          expect(records[0].user.firstName).toBe('Zed');
        }, { user: userScope }, []));
      });

      it('does not list the related records of a record by a hidden value of theirs', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const params = {
          ...listParams, recordId: '100', associationName: 'addresses', filters: byFirstName('Richard'),
        };

        const [records] = await new HasManyGetter(models.user, models.address, null, params, user)
          .perform();
        const count = await new HasManyGetter(models.user, models.address, null, params, user)
          .count();

        expect(ids(records)).toStrictEqual([]);
        expect(count).toBe(0);
      }, { user: { ...userScope, value: 102 } }));

      it('leaves records whose related record is hidden out of a pie grouped on its field', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);

        const stat = await new PieStatGetter(models.address, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'address',
          groupByFieldName: 'user:firstName',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        expect(stat.value.map(({ key, value }) => [key, Number(value)]))
          .toStrictEqual([['Richard', 4], ['null', 1]]);
      }));

      // Cards have a composite primary key and belong to a user. Wallets belong to a card by one of
      // its key columns, and both are listed from their user.
      async function defineCards(models) {
        const { sequelize } = models.user;
        const card = sequelize.define('card', {
          a: { type: Sequelize.INTEGER, primaryKey: true },
          b: { type: Sequelize.INTEGER, primaryKey: true },
          label: { type: Sequelize.STRING },
          userId: { type: Sequelize.INTEGER },
        });
        const wallet = sequelize.define('wallet', {
          name: { type: Sequelize.STRING },
          cardA: { type: Sequelize.INTEGER },
          ownerId: { type: Sequelize.INTEGER },
        });
        card.belongsTo(models.user, { foreignKey: 'userId', constraints: false });
        models.user.hasMany(card, { foreignKey: 'userId', constraints: false });
        wallet.belongsTo(card, { foreignKey: 'cardA', targetKey: 'a', constraints: false });
        models.user.hasMany(wallet, { foreignKey: 'ownerId', constraints: false });
        await card.sync({ force: true });
        await wallet.sync({ force: true });

        Interface.Schemas.schemas.card = {
          name: 'card',
          idField: 'forestCompositePrimary',
          primaryKeys: ['a', 'b'],
          isCompositePrimary: true,
          fields: [
            { field: 'a', type: 'Number' },
            { field: 'b', type: 'Number' },
            { field: 'label', type: 'String' },
            { field: 'user', type: 'Number', reference: 'user.primaryId' },
          ],
        };
        Interface.Schemas.schemas.wallet = {
          name: 'wallet',
          idField: 'id',
          primaryKeys: ['id'],
          isCompositePrimary: false,
          fields: [
            { field: 'id', type: 'Number' },
            { field: 'name', type: 'String' },
            { field: 'card', type: 'Number', reference: 'card.a' },
          ],
        };

        // Card 'one' belongs to Abe, 'two' to Zed, 'three' to nobody. Wallets 1 to 3 hold them,
        // wallet 4 holds none.
        await card.bulkCreate([
          {
            a: 1, b: 1, label: 'one', userId: 200,
          },
          {
            a: 2, b: 1, label: 'two', userId: 201,
          },
          { a: 3, b: 1, label: 'three' },
        ]);
        await wallet.bulkCreate([
          { id: 1, cardA: 1, ownerId: 100 },
          { id: 2, cardA: 2, ownerId: 100 },
          { id: 3, cardA: 3, ownerId: 100 },
          { id: 4, ownerId: 100 },
        ]);
        return { card, wallet };
      }
      const labels = (records) => records.map((record) => record.label).sort();
      const labelIs = (value) => JSON.stringify({ field: 'card:label', operator: 'equal', value });
      const labelBlank = JSON.stringify({ field: 'card:label', operator: 'blank', value: null });
      // The card scope goes through the card's own relation: it keeps Abe's card only.
      const cardScope = firstNameIs('Abe');

      it('applies the scope of a collection with a composite key to related values as stored', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const { card } = await defineCards(models);
        const params = { ...baseParams, fields: { card: 'a,b,label,user', user: 'firstName' } };

        const [records] = await new ResourcesGetter(card, null, params, user).perform();
        const count = await new ResourcesGetter(card, null, params, user).count();

        expect(labels(records)).toStrictEqual(['two']);
        expect(count).toBe(1);
      }, { user: userScope, card: firstNameIs('Zed') }));

      it('reads the related record of a composite-key record as stored for code calling the getter itself', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const { card } = await defineCards(models);
        const params = { ...baseParams, fields: { card: 'a,b,label,user', user: 'firstName' }, sort: 'a' };

        const [records] = await new ResourcesGetter(
          card, null, params, user, { redactRelatedRecords: false },
        ).perform();

        expect(records.map((record) => [record.label, record.user?.firstName ?? null]))
          .toStrictEqual([['one', 'Abe'], ['two', 'Zed'], ['three', null]]);
      }));

      it('does not list a record with a composite key by a hidden related value its scope allows', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const { card } = await defineCards(models);
        const params = { ...baseParams, filters: byFirstName('Zed') };

        const [records] = await new ResourcesGetter(card, null, params, user).perform();

        expect(labels(records)).toStrictEqual([]);
      }, { user: userScope, card: firstNameIs('Zed') }));

      it('does not let the scope of a collection with a composite key match a hidden related record as blank', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const { card } = await defineCards(models);

        const [records] = await new ResourcesGetter(card, null, baseParams, user).perform();
        const count = await new ResourcesGetter(card, null, baseParams, user).count();

        expect(labels(records)).toStrictEqual(['three']);
        expect(count).toBe(1);
      }, {
        user: userScope,
        card: { field: 'user:firstName', operator: 'blank', value: null },
      }));

      it('applies the scope of records with a composite key listed from a record to related values as stored', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const { card } = await defineCards(models);
        const params = { ...baseParams, recordId: '201', associationName: 'cards' };

        const [records] = await new HasManyGetter(models.user, card, null, params, user).perform();
        const count = await new HasManyGetter(models.user, card, null, params, user).count();

        expect(labels(records)).toStrictEqual(['two']);
        expect(count).toBe(1);
      }, { user: userScope, card: firstNameIs('Zed') }));

      it('hides related records with a composite key by a scope going through their own relations', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(3);
        const { wallet } = await defineCards(models);
        const walletsBy = async (filters) => {
          const params = { ...baseParams, fields: { wallet: 'id,card', card: 'label' }, filters };
          const [records] = await new ResourcesGetter(wallet, null, params, user).perform();
          return ids(records).sort();
        };

        expect(await walletsBy(labelIs('one'))).toStrictEqual([1]);
        expect(await walletsBy(labelIs('two'))).toStrictEqual([]);
        expect(await walletsBy(labelBlank)).toStrictEqual([2, 3, 4]);
      }, { card: cardScope }, ['card']));

      it('hides related records with a composite key in records listed from a record', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(3);
        const { wallet } = await defineCards(models);
        const walletsBy = async (filters) => {
          const params = {
            ...baseParams, recordId: '100', associationName: 'wallets', filters,
          };
          const [records] = await new HasManyGetter(models.user, wallet, null, params, user)
            .perform();
          return ids(records).sort();
        };

        expect(await walletsBy(labelIs('one'))).toStrictEqual([1]);
        expect(await walletsBy(labelIs('two'))).toStrictEqual([]);
        expect(await walletsBy(labelBlank)).toStrictEqual([2, 3, 4]);
      }, { card: cardScope }, ['card']));

      it('leaves records whose related record with a composite key is hidden out of a pie', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        const { wallet } = await defineCards(models);

        const stat = await new PieStatGetter(wallet, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'wallet',
          groupByFieldName: 'card:label',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        expect(stat.value.map(({ key, value }) => [key, Number(value)]).sort())
          .toStrictEqual([['null', 1], ['one', 1]]);
      }, { card: cardScope }, ['card']));

      it('filters on related values with a composite key as stored when their scope joins a relation under the same alias', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const { card, wallet } = await defineCards(models);
        // A relation of card named card: in the subquery, its join would hide the wallet's card.
        card.belongsTo(models.user, { foreignKey: 'userId', as: 'card', constraints: false });
        Interface.Schemas.schemas.card.fields.push(
          { field: 'card', type: 'Number', reference: 'user.primaryId' },
        );
        const params = {
          ...baseParams, fields: { wallet: 'id,card', card: 'label' }, filters: labelIs('two'),
        };

        const [records] = await new ResourcesGetter(wallet, null, params, user).perform();

        expect(ids(records)).toStrictEqual([2]);
      }, { card: { field: 'card:firstName', operator: 'equal', value: 'Abe' } }, ['card']));

      it('filters on related values with a composite key as stored when the query minifies its aliases', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const { wallet } = await defineCards(models);
        const params = {
          ...baseParams, fields: { wallet: 'id,card', card: 'label' }, filters: labelIs('two'),
        };
        // The connection is shared with the other tests.
        models.user.sequelize.options.minifyAliases = true;
        let records;
        try {
          [records] = await new ResourcesGetter(wallet, null, params, user).perform();
        } finally {
          models.user.sequelize.options.minifyAliases = false;
        }

        expect(ids(records)).toStrictEqual([2]);
      }, { card: cardScope }, ['card']));

      it('applies the scope of a collection with a composite key to related values as stored when the query minifies its aliases', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const { card } = await defineCards(models);
        const params = { ...baseParams, fields: { card: 'a,b,label,user', user: 'firstName' } };
        // The connection is shared with the other tests.
        models.user.sequelize.options.minifyAliases = true;
        let records;
        try {
          [records] = await new ResourcesGetter(card, null, params, user).perform();
        } finally {
          models.user.sequelize.options.minifyAliases = false;
        }

        expect(labels(records)).toStrictEqual(['two']);
      }, { user: userScope, card: firstNameIs('Zed') }));

      it('does not count a record by a hidden related value in a value chart', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);

        const stat = await new ValueStatGetter(models.address, {
          ...baseParams,
          type: 'Value',
          sourceCollectionName: 'address',
          aggregator: 'Count',
          filter: firstNameIs('Zed'),
        }, options, user).perform();

        expect(stat.value.countCurrent).toBe(0);
      }));

      it('counts the previous period of a value chart with related records under their own scope', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        // Created yesterday, so in the previous period of today. Its user is created today.
        await models.address.create({ id: 220, city: 'Metz', userId: 100 });
        await models.address.sequelize.getQueryInterface().bulkUpdate(
          models.address.getTableName(),
          { [models.address.rawAttributes.createdAt.field]: new Date(Date.now() - 86400000) },
          { id: 220 },
        );

        const stat = await new ValueStatGetter(models.address, {
          ...baseParams,
          type: 'Value',
          sourceCollectionName: 'address',
          aggregator: 'Count',
          filter: JSON.stringify({
            aggregator: 'and',
            conditions: [
              { field: 'createdAt', operator: 'today', value: null },
              firstNameIs('Richard'),
            ],
          }),
        }, options, user).perform();

        expect(stat.value.countPrevious).toBe(1);
      }, { user: { field: 'createdAt', operator: 'today', value: null } }));

      it('does not count a record by a hidden related value in a line chart', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);

        const stat = await new LineStatGetter(models.address, {
          ...baseParams,
          type: 'Line',
          sourceCollectionName: 'address',
          groupByFieldName: 'createdAt',
          timeRange: 'Day',
          aggregator: 'Count',
          filter: firstNameIs('Zed'),
        }, options, user).perform();

        expect(stat.value).toStrictEqual([]);
      }));

      describe('with the charted collection scoped on a hidden related value', () => {
        const ownScope = { user: userScope, address: firstNameIs('Zed') };

        it('counts it as stored in a value chart', () => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(1);

          const stat = await new ValueStatGetter(models.address, {
            ...baseParams,
            type: 'Value',
            sourceCollectionName: 'address',
            aggregator: 'Count',
            filter: null,
          }, options, user).perform();

          expect(stat.value.countCurrent).toBe(1);
        }, ownScope));

        it('counts it as stored in a line chart', () => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(1);

          const stat = await new LineStatGetter(models.address, {
            ...baseParams,
            type: 'Line',
            sourceCollectionName: 'address',
            groupByFieldName: 'createdAt',
            timeRange: 'Day',
            aggregator: 'Count',
            filter: null,
          }, options, user).perform();

          expect(stat.value.map(({ values }) => values.value)).toStrictEqual([1]);
        }, ownScope));

        it('counts it as stored in a pie chart', () => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(1);

          const stat = await new PieStatGetter(models.address, {
            ...baseParams,
            type: 'Pie',
            sourceCollectionName: 'address',
            groupByFieldName: 'city',
            aggregator: 'Count',
            filter: null,
          }, options, user).perform();

          expect(stat.value.map(({ key, value }) => [key, Number(value)]))
            .toStrictEqual([['Nice', 1]]);
        }, ownScope));
      });

      it('filters on related values as stored when their scope does not apply to related records', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(1);
        const params = { ...listParams, filters: byFirstName('Zed') };

        const [records] = await new ResourcesGetter(models.address, null, params, user).perform();

        expect(ids(records)).toStrictEqual([211]);
      }, { user: userScope }, []));

      it('applies the scope of the listed collection to related values as stored', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);

        const [records] = await new ResourcesGetter(models.address, null, listParams, user)
          .perform();
        const count = await new ResourcesGetter(models.address, null, listParams, user).count();

        expect(ids(records)).toStrictEqual([211]);
        expect(count).toBe(1);
      }, { user: userScope, address: firstNameIs('Zed') }));

      it('does not let the scope of the listed collection match a hidden related record as blank', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);

        const [records] = await new ResourcesGetter(models.address, null, listParams, user)
          .perform();
        const count = await new ResourcesGetter(models.address, null, listParams, user).count();

        expect(ids(records)).toStrictEqual([104]);
        expect(count).toBe(1);
      }, {
        user: userScope,
        address: { field: 'user:firstName', operator: 'blank', value: null },
      }));

      it('applies the scope of related records listed from a record to related values as stored', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const params = { ...listParams, recordId: '100', associationName: 'addresses' };

        const [records] = await new HasManyGetter(models.user, models.address, null, params, user)
          .perform();
        const count = await new HasManyGetter(models.user, models.address, null, params, user)
          .count();

        expect(ids(records).sort()).toStrictEqual([100, 101, 102, 103]);
        expect(count).toBe(4);
      }, { user: { ...userScope, value: 102 }, address: firstNameIs('Richard') }));

      it('hides related records by a scope going through their own relations', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        const [gold, silver] = await models.member.bulkCreate([{ name: 'Ann' }, { name: 'Bob' }]);
        await models.membership.bulkCreate([
          { type: 'gold', memberId: gold.id }, { type: 'silver', memberId: silver.id },
        ]);
        const [, bobsFriend] = await models.friend.bulkCreate([
          { name: 'Cid', memberId: gold.id }, { name: 'Dee', memberId: silver.id },
        ]);
        const friendsBy = async (operator, value) => {
          const params = {
            ...baseParams,
            fields: { friend: 'id,name,member', member: 'name' },
            filters: JSON.stringify({ field: 'member:name', operator, value }),
          };
          const [records] = await new ResourcesGetter(models.friend, null, params, user).perform();
          return ids(records);
        };

        expect(await friendsBy('equal', 'Bob')).toStrictEqual([]);
        expect(await friendsBy('blank', null)).toStrictEqual([bobsFriend.id]);
      }, { member: { field: 'membership:type', operator: 'equal', value: 'gold' } }, ['member']));

      it('hides related records by a scope going through their own relations whatever their default scope selects', () => withRelatedScopes(async ({ models }) => {
        expect.assertions(2);
        models.member.addScope(
          'defaultScope',
          { attributes: ['id', 'name'], order: [['id', 'DESC']] },
          { override: true },
        );
        const [gold, silver] = await models.member.bulkCreate([{ name: 'Ann' }, { name: 'Bob' }]);
        await models.membership.bulkCreate([
          { type: 'gold', memberId: gold.id }, { type: 'silver', memberId: silver.id },
        ]);
        const [, bobsFriend] = await models.friend.bulkCreate([
          { name: 'Cid', memberId: gold.id }, { name: 'Dee', memberId: silver.id },
        ]);
        const friendsBy = async (operator, value) => {
          const params = {
            ...baseParams,
            fields: { friend: 'id,name,member', member: 'name' },
            filters: JSON.stringify({ field: 'member:name', operator, value }),
          };
          const [records] = await new ResourcesGetter(models.friend, null, params, user).perform();
          return ids(records);
        };

        expect(await friendsBy('equal', 'Bob')).toStrictEqual([]);
        expect(await friendsBy('blank', null)).toStrictEqual([bobsFriend.id]);
      }, { member: { field: 'membership:type', operator: 'equal', value: 'gold' } }, ['member']));

      it('leaves records whose hasOne related record is hidden out of a pie grouped on its field', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        const members = await models.member.bulkCreate([{ name: 'Ann' }, { name: 'Bob' }, { name: 'Cid' }]);
        // Membership ids differ from member ids, so only the hasOne key pair can join them.
        await models.membership.bulkCreate([{ type: 'none' }, { type: 'none' }, { type: 'none' }]);
        await models.membership.bulkCreate([
          { type: 'gold', memberId: members[0].id }, { type: 'silver', memberId: members[1].id },
        ]);

        const stat = await new PieStatGetter(models.member, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'member',
          groupByFieldName: 'membership:type',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        expect(stat.value.map(({ key, value }) => [key, Number(value)]).sort())
          .toStrictEqual([['gold', 1], ['null', 1]]);
      }, { membership: { field: 'type', operator: 'equal', value: 'gold' } }, ['membership']));

      it('leaves records out of a pie by a hidden related record keyed on a mapped column', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        const customers = await models.customer.bulkCreate([{ name: 'a' }, { name: 'b' }, { name: 'c' }]);
        await models.picture.bulkCreate([
          { customerId: customers[0].id, customerIdKey: customers[0].id, name: 'shown' },
          { customerId: customers[1].id, customerIdKey: customers[1].id, name: 'hidden' },
        ]);
        // The shared schema names customer 'owner', which a count cannot reach.
        Interface.Schemas.schemas.customer.name = 'customer';

        const stat = await new PieStatGetter(models.customer, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'customer',
          groupByFieldName: 'picture:name',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        expect(stat.value.map(({ key, value }) => [key, Number(value)]).sort())
          .toStrictEqual([['null', 1], ['shown', 1]]);
      }, { picture: { field: 'name', operator: 'equal', value: 'shown' } }, ['picture']));

      it('keeps records whose related record is soft-deleted in the empty group of a pie', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        const { sequelize } = models.user;
        const tag = sequelize.define('tag', { name: Sequelize.STRING }, { paranoid: true });
        const sticker = sequelize.define('sticker', { tagId: Sequelize.INTEGER });
        sticker.belongsTo(tag, { constraints: false });
        await sticker.drop();
        await tag.sync({ force: true });
        await sticker.sync({ force: true });
        const schemaOf = (name, fields) => ({
          name, idField: 'id', primaryKeys: ['id'], isCompositePrimary: false, fields,
        });
        Interface.Schemas.schemas.tag = schemaOf('tag', [
          { field: 'id', type: 'Number' }, { field: 'name', type: 'String' },
        ]);
        Interface.Schemas.schemas.sticker = schemaOf('sticker', [
          { field: 'id', type: 'Number' }, { field: 'tag', type: 'Number', reference: 'tag.id' },
        ]);
        const [shown, hidden, gone] = await tag.bulkCreate([
          { name: 'shown' }, { name: 'hidden' }, { name: 'gone' },
        ]);
        await gone.destroy();
        await sticker.bulkCreate([
          { tagId: shown.id }, { tagId: hidden.id }, { tagId: gone.id }, { tagId: null },
        ]);

        const stat = await new PieStatGetter(sticker, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'sticker',
          groupByFieldName: 'tag:name',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        expect(stat.value.map(({ key, value }) => [key, Number(value)]).sort())
          .toStrictEqual([['null', 2], ['shown', 1]]);
      }, { tag: { field: 'name', operator: 'equal', value: 'shown' } }, ['tag']));


      it('leaves records whose soft-deleted related record a default scope shows out of a pie when its scope hides it', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        const { sequelize } = models.user;
        const tag = sequelize.define('tag', { name: Sequelize.STRING }, {
          paranoid: true, defaultScope: { paranoid: false },
        });
        const sticker = sequelize.define('sticker', { tagId: Sequelize.INTEGER });
        sticker.belongsTo(tag, { constraints: false });
        await sticker.drop();
        await tag.sync({ force: true });
        await sticker.sync({ force: true });
        const schemaOf = (name, fields) => ({
          name, idField: 'id', primaryKeys: ['id'], isCompositePrimary: false, fields,
        });
        Interface.Schemas.schemas.tag = schemaOf('tag', [
          { field: 'id', type: 'Number' }, { field: 'name', type: 'String' },
        ]);
        Interface.Schemas.schemas.sticker = schemaOf('sticker', [
          { field: 'id', type: 'Number' }, { field: 'tag', type: 'Number', reference: 'tag.id' },
        ]);
        const [shown, hidden, gone] = await tag.bulkCreate([
          { name: 'shown' }, { name: 'hidden' }, { name: 'gone' },
        ]);
        await gone.destroy();
        await sticker.bulkCreate([
          { tagId: shown.id }, { tagId: hidden.id }, { tagId: gone.id }, { tagId: null },
        ]);

        const stat = await new PieStatGetter(sticker, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'sticker',
          groupByFieldName: 'tag:name',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        expect(stat.value.map(({ key, value }) => [key, Number(value)]).sort())
          .toStrictEqual([['null', 1], ['shown', 1]]);
      }, { tag: { field: 'name', operator: 'equal', value: 'shown' } }, ['tag']));
      // Places are hidden by their name. A payer's billing place is the one of kind billing, and
      // places a default scope leaves out read as absent.
      async function definePlaces(models) {
        const { sequelize } = models.user;
        const place = sequelize.define('place', {
          name: Sequelize.STRING,
          kind: Sequelize.STRING,
          payerId: Sequelize.INTEGER,
          active: Sequelize.BOOLEAN,
        }, { defaultScope: { where: { active: true } } });
        const payer = sequelize.define('payer', { name: Sequelize.STRING });
        payer.hasOne(place, {
          as: 'billing', foreignKey: 'payerId', scope: { kind: 'billing' }, constraints: false,
        });
        await payer.sync({ force: true });
        await place.sync({ force: true });
        const schemaOf = (name, fields) => ({
          name, idField: 'id', primaryKeys: ['id'], isCompositePrimary: false, fields,
        });
        Interface.Schemas.schemas.place = schemaOf('place', [
          { field: 'id', type: 'Number' }, { field: 'name', type: 'String' },
        ]);
        Interface.Schemas.schemas.payer = schemaOf('payer', [
          { field: 'id', type: 'Number' }, { field: 'name', type: 'String' },
        ]);
        return { payer, place };
      }
      it('keeps records whose related record its relation or default scope leaves out in the empty group of a pie', () => withRelatedScopes(async ({ models, options }) => {
        expect.assertions(1);
        const { payer, place } = await definePlaces(models);
        const [ann, bob, cid, dee] = await payer.bulkCreate([
          { name: 'Ann' }, { name: 'Bob' }, { name: 'Cid' }, { name: 'Dee' },
        ]);
        await place.bulkCreate([
          {
            name: 'shown', kind: 'billing', active: true, payerId: ann.id,
          },
          {
            name: 'hidden', kind: 'billing', active: true, payerId: bob.id,
          },
          {
            name: 'hidden', kind: 'shipping', active: true, payerId: cid.id,
          },
          {
            name: 'hidden', kind: 'billing', active: false, payerId: dee.id,
          },
        ]);

        const stat = await new PieStatGetter(payer, {
          ...baseParams,
          type: 'Pie',
          sourceCollectionName: 'payer',
          groupByFieldName: 'billing:name',
          aggregator: 'Count',
          filter: null,
        }, options, user).perform();

        // Cid has a shipping place only, and Dee's billing place is left out by the default scope.
        expect(stat.value.map(({ key, value }) => [key, Number(value)]).sort())
          .toStrictEqual([['null', 2], ['shown', 1]]);
      }, { place: { field: 'name', operator: 'equal', value: 'shown' } }, ['place']));

      describe('when serving records read as stored', () => {
        const readAll = async (models) => {
          const [records] = await new ResourcesGetter(
            models.address, null, { ...listParams, sort: 'id' }, user, { redactRelatedRecords: false },
          ).perform();
          return records;
        };
        const byId = (records, id) => records.find((record) => Number(record.id) === id);

        it('empties on a copy the related record the scope hides', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(5);
          const records = await readAll(models);

          const served = await redactCopies(models.address, records, user, baseParams);

          expect(ids(served)).toStrictEqual(ids(records));
          expect(byId(served, 211).get({ plain: true })).toMatchObject({ city: 'Nice', user: null });
          expect(byId(served, 211)).toBeInstanceOf(models.address);
          expect(byId(records, 211).user.firstName).toBe('Zed');
          expect(byId(served, 100)).toBe(byId(records, 100));
        }));

        it('keeps the link of a record saved after it was served', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(3);
          const record = await new ResourceGetter(
            models.address, { ...baseParams, recordId: '211' }, user, { redactRelatedRecords: false },
          ).perform();
          record.city = 'Paris';

          const [served] = await redactCopies(models.address, [record], user, baseParams);
          expect([served.city, served.userId, served.user]).toStrictEqual(['Paris', null, null]);
          expect(record.changed()).toStrictEqual(['city']);
          await record.save();

          const { city, userId } = await models.address.findByPk(211);
          expect([city, userId]).toStrictEqual(['Paris', 201]);
        }));

        it('checks a relation given as a bare key', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const records = [{ id: 1, user: 100 }, { id: 2, user: 201 }];

          const served = await redactCopies(models.address, records, user, baseParams);

          expect(served.map((record) => record.user)).toStrictEqual([100, null]);
        }));

        it('checks a foreign key by its stored value when its model reads it through a getter', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const { sequelize } = models.user;
          const tag = sequelize.define('tag', {
            userId: {
              type: Sequelize.INTEGER,
              get() {
                const value = this.getDataValue('userId');
                return value === null ? value : `U-${value}`;
              },
            },
          });
          tag.belongsTo(models.user, { foreignKey: 'userId', constraints: false });
          await tag.sync({ force: true });
          await tag.bulkCreate([{ id: 1, userId: 100 }, { id: 2, userId: 201 }]);
          const records = await tag.findAll({ order: [['id', 'ASC']] });

          const served = await redactCopies(tag, records, user, baseParams);

          expect(served[0]).toBe(records[0]);
          expect(served[1].userId).toBeNull();
        }));

        it('checks a foreign key against the stored key of a related record read through a getter', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const { sequelize } = models.user;
          const badge = sequelize.define('badge', {
            code: {
              type: Sequelize.STRING,
              unique: true,
              get() {
                const value = this.getDataValue('code');
                return value === null ? value : value.toUpperCase();
              },
            },
            level: Sequelize.STRING,
          });
          const pass = sequelize.define('pass', { badgeCode: Sequelize.STRING });
          pass.belongsTo(badge, { foreignKey: 'badgeCode', targetKey: 'code', constraints: false });
          const { schemas } = Interface.Schemas;
          schemas.badge = {
            ...schemas.address,
            name: 'badge',
            fields: [
              { field: 'id', type: 'Number', columnName: 'id' },
              { field: 'level', type: 'String', columnName: 'level' },
            ],
          };
          try {
            await badge.sync({ force: true });
            await pass.sync({ force: true });
            await badge.bulkCreate([{ id: 1, code: 'abc', level: 'shown' }, { id: 2, code: 'xyz', level: 'hidden' }]);
            await pass.bulkCreate([{ id: 1, badgeCode: 'abc' }, { id: 2, badgeCode: 'xyz' }]);
            const records = await pass.findAll({ order: [['id', 'ASC']] });

            const served = await redactCopies(pass, records, user, baseParams);

            expect(served[0]).toBe(records[0]);
            expect(served[1].badgeCode).toBeNull();
          } finally {
            delete schemas.badge;
          }
        }, { badge: { field: 'level', operator: 'equal', value: 'shown' } }, ['badge']));

        it('returns the records given when the scope does not apply to related records', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const records = await readAll(models);

          const served = await redactCopies(models.address, records, user, baseParams);

          expect(served.every((record, index) => record === records[index])).toBe(true);
        }, { user: userScope }, []));
      });

      describe('on the foreign key of a relation', () => {
        const byUserId = (operator, value) => ({
          ...listParams, filters: JSON.stringify({ field: 'userId', operator, value }),
        });
        const valueOfUserId = (models, options, aggregator) => new ValueStatGetter(models.address, {
          ...baseParams,
          type: 'Value',
          sourceCollectionName: 'address',
          aggregator,
          aggregateFieldName: 'userId',
          filter: null,
        }, options, user).perform();

        it.each([
          [201, []],
          [100, [100, 101, 102, 103]],
        ])('filters on the foreign key %s as the relation is served', (value, expected) => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const params = byUserId('equal', value);

          const [records] = await new ResourcesGetter(models.address, null, params, user).perform();
          const count = await new ResourcesGetter(models.address, null, params, user).count();

          expect(ids(records).sort()).toStrictEqual(expected);
          expect(count).toBe(expected.length);
        }));

        it('reads the foreign key of a record whose related record is hidden as blank', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const params = byUserId('blank', null);

          const [records] = await new ResourcesGetter(models.address, null, params, user).perform();

          expect(ids(records).sort()).toStrictEqual([104, 210, 211]);
        }));

        it.each(['userId', '-userId'])('sorts records whose related record is hidden with the empty ones on %s', (sort) => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          // A hidden user ordered before the visible one by its key.
          await models.user.create({ primaryId: 50, firstName: 'Amy' });
          await models.address.create({ id: 212, city: 'Metz', userId: 50 });

          const params = { ...listParams, sort };
          const [records] = await new ResourcesGetter(models.address, null, params, user).perform();
          const emptyPositions = ids(records)
            .map((id, position) => ([104, 210, 211, 212].includes(id) ? position : null))
            .filter((position) => position !== null);

          expect(emptyPositions[3] - emptyPositions[0]).toBe(3);
        }));

        it.each([['Count', 4], ['Sum', 400]])('aggregates the foreign key with %s as the relation is served', (aggregator, expected) => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(1);

          const stat = await valueOfUserId(models, options, aggregator);

          expect(Number(stat.value.countCurrent)).toBe(expected);
        }));

        it('applies the scope of the listed collection to the foreign key as stored', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);

          const [records] = await new ResourcesGetter(models.address, null, listParams, user)
            .perform();

          expect(ids(records)).toStrictEqual([211]);
        }, { user: userScope, address: { field: 'userId', operator: 'equal', value: 201 } }));

        describe('in an export', () => {
          // Cells as the CSV export writes them: the record's value for each requested field.
          async function exportCells(model, fields, columns) {
            const { fields: schemaFields } = Interface.Schemas.schemas[model.name];
            schemaFields.push({ field: 'label', isVirtual: true, type: 'String' });
            const rows = [];
            try {
              await new ResourcesExporter(model, null, { ...baseParams, fields }, null, user)
                .perform(async (records) => {
                  rows.push(...records.map((record) => columns.map((column) => {
                    const value = record[column];
                    return value === null || value === undefined ? '' : String(value);
                  })));
                });
            } finally {
              schemaFields.pop();
            }
            return rows.sort((a, b) => Number(a[0]) - Number(b[0]));
          }
          const expectedKeys = [
            ['100', '100'], ['101', '100'], ['102', '100'], ['103', '100'],
            ['104', ''], ['210', ''], ['211', ''],
          ];

          it('empties the foreign key of a record whose related record is hidden', () => withRelatedScopes(async ({ models }) => {
            expect.assertions(1);

            const cells = await exportCells(models.address, { address: 'id,userId,label' }, ['id', 'userId']);

            expect(cells).toStrictEqual(expectedKeys);
          }));

          it('empties the foreign key of a record whose related record is hidden with the relation requested', () => withRelatedScopes(async ({ models }) => {
            expect.assertions(1);
            const fields = { address: 'id,userId,label,user', user: 'firstName' };

            const cells = await exportCells(models.address, fields, ['id', 'userId']);

            expect(cells).toStrictEqual(expectedKeys);
          }));

          it('exports the foreign key as stored when the related scope does not apply to related records', () => withRelatedScopes(async ({ models }) => {
            expect.assertions(1);

            const cells = await exportCells(models.address, { address: 'id,userId,label' }, ['id', 'userId']);

            expect(cells.slice(-2)).toStrictEqual([['210', '200'], ['211', '201']]);
          }, { user: userScope }, []));

          it('keeps a foreign key that is part of the primary key', () => withRelatedScopes(async ({ models }) => {
            expect.assertions(1);
            const [shown, other] = await models.customer.bulkCreate([{ name: 'shown' }, { name: 'other' }]);
            await models.picture.bulkCreate([
              { customerId: shown.id, name: 'a' }, { customerId: other.id, name: 'b' },
            ]);

            const cells = await exportCells(models.picture, { picture: 'customerId,customerIdKey,label' }, ['name', 'customerIdKey']);

            expect(cells.map(([, key]) => key).sort())
              .toStrictEqual([String(shown.id), String(other.id)].sort());
          }, { customer: { field: 'name', operator: 'equal', value: 'shown' } }, ['customer']));
        });

        it('reads the foreign key as stored when the related scope does not apply to related records', () => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(2);
          const params = byUserId('equal', 201);

          const [records] = await new ResourcesGetter(models.address, null, params, user).perform();
          const stat = await valueOfUserId(models, options, 'Sum');

          expect(ids(records)).toStrictEqual([211]);
          expect(Number(stat.value.countCurrent)).toBe(801);
        }, { user: userScope }, []));
      });

      describe('on the foreign key a related record holds', () => {
        // Invoices belong to an address, and addresses to a user. Invoice 1's user is in the scope,
        // those of invoices 2 and 3 are not, invoice 4's address has no user, invoice 5 no address.
        async function defineInvoices(models) {
          const { sequelize } = models.user;
          const invoice = sequelize.define('invoice', {
            name: { type: Sequelize.STRING },
            ownerId: { type: Sequelize.INTEGER },
          });
          invoice.belongsTo(models.address, { foreignKey: 'addressId', constraints: false });
          models.user.hasMany(invoice, { foreignKey: 'ownerId', constraints: false });
          await invoice.sync({ force: true });
          Interface.Schemas.schemas.invoice = {
            name: 'invoice',
            idField: 'id',
            primaryKeys: ['id'],
            isCompositePrimary: false,
            fields: [
              { field: 'id', type: 'Number' },
              { field: 'name', type: 'String' },
              { field: 'address', type: 'Number', reference: 'address.id' },
            ],
          };
          // A user outside the scope ordered before the one in it by its key.
          await models.user.create({ primaryId: 50, firstName: 'Amy' });
          await models.address.create({ id: 212, city: 'Metz', userId: 50 });
          await invoice.bulkCreate([
            { id: 1, addressId: 100, ownerId: 100 },
            { id: 2, addressId: 211, ownerId: 100 },
            { id: 3, addressId: 212, ownerId: 100 },
            { id: 4, addressId: 104, ownerId: 100 },
            { id: 5, ownerId: 100 },
          ]);
          return invoice;
        }
        const invoiceParams = {
          ...baseParams,
          fields: { invoice: 'id,name,address', address: 'city' },
          page: { number: '1', size: '30' },
        };
        const userIdIs = (operator, value) => ({ field: 'address:userId', operator, value });
        const byUserId = (operator, value) => ({
          ...invoiceParams, filters: JSON.stringify(userIdIs(operator, value)),
        });
        const sortedIds = (records) => ids(records).sort();
        const invoicesOfUser = (models, invoice, params) => new HasManyGetter(
          models.user, invoice, null, { ...params, recordId: '100', associationName: 'invoices' }, user,
        );
        const listBy = async (model, filters, params = {}) => {
          const [records] = await new ResourcesGetter(model, null, {
            ...baseParams, page: { number: '1', size: '30' }, ...params, filters: JSON.stringify(filters),
          }, user).perform();
          return sortedIds(records);
        };

        it.each([
          ['equal', 201, []],
          ['equal', 100, [1]],
          ['not_equal', 100, []],
          ['greater_than', 10, [1]],
          ['in', '50,100,201', [1]],
          ['present', null, [1]],
          ['blank', null, [2, 3, 4, 5]],
        ])('filters with %s %s as the relation is served', (operator, value, expected) => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          const params = byUserId(operator, value);

          const [records] = await new ResourcesGetter(invoice, null, params, user).perform();
          const count = await new ResourcesGetter(invoice, null, params, user).count();

          expect(sortedIds(records)).toStrictEqual(expected);
          expect(count).toBe(expected.length);
        }));

        it('filters in a nested group as the relation is served', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);
          const filters = JSON.stringify({
            aggregator: 'and',
            conditions: [
              { field: 'address:city', operator: 'present', value: null },
              { aggregator: 'or', conditions: [userIdIs('equal', 201), userIdIs('equal', 100)] },
            ],
          });

          const [records] = await new ResourcesGetter(
            invoice, null, { ...invoiceParams, filters }, user,
          ).perform();

          expect(sortedIds(records)).toStrictEqual([1]);
        }));

        it('filters the records listed from a record as the relation is served', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(3);
          const invoice = await defineInvoices(models);

          const [hidden] = await invoicesOfUser(models, invoice, byUserId('equal', 201)).perform();
          const [shown] = await invoicesOfUser(models, invoice, byUserId('present', null)).perform();
          const count = await invoicesOfUser(models, invoice, byUserId('blank', null)).count();

          expect(ids(hidden)).toStrictEqual([]);
          expect(ids(shown)).toStrictEqual([1]);
          expect(count).toBe(4);
        }));

        it('sorts and serves the key on the records listed from a record as the relation is served', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);

          const [sorted] = await invoicesOfUser(models, invoice, {
            ...invoiceParams,
            fields: { invoice: 'id,address', address: 'userId' },
            sort: '-address.userId,-id',
          }).perform();

          // Those whose key is not served are tied, so the next sort orders them.
          expect(ids(sorted).filter((id) => id !== 1)).toStrictEqual([5, 4, 3, 2]);
          expect(sorted.filter(({ address }) => address?.userId).map(({ id }) => id))
            .toStrictEqual([1]);
        }));

        it.each(['address.userId', '-address.userId'])('sorts records whose key is not served with the empty ones on %s', (sort) => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);

          const [records] = await new ResourcesGetter(
            invoice, null, { ...invoiceParams, sort }, user,
          ).perform();

          // The only key served comes first or last: no stored key orders the others around it.
          expect(records).toHaveLength(5);
          expect([0, 4]).toContain(ids(records).indexOf(1));
        }));

        it('sorts the keys served in the order asked', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          await invoice.destroy({ where: { id: [4, 5] } });
          const sortedBy = async (sort) => {
            const [records] = await new ResourcesGetter(
              invoice, null, { ...invoiceParams, sort }, user,
            ).perform();
            return ids(records).filter((id) => id !== 3);
          };

          expect(await sortedBy('address.userId')).toStrictEqual([1, 2]);
          expect(await sortedBy('-address.userId')).toStrictEqual([2, 1]);
        }, { user: { field: 'primaryId', operator: 'greater_than', value: 60 } }));

        it('filters a value chart as the relation is served', () => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          const countBy = async (value) => {
            const stat = await new ValueStatGetter(invoice, {
              ...baseParams,
              type: 'Value',
              sourceCollectionName: 'invoice',
              aggregator: 'Count',
              filter: JSON.stringify(userIdIs('equal', value)),
            }, options, user).perform();
            return Number(stat.value.countCurrent);
          };

          expect(await countBy(201)).toBe(0);
          expect(await countBy(100)).toBe(1);
        }));

        it('reads the key as empty when the record holding it is outside its own scope', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);

          const [records] = await new ResourcesGetter(
            invoice, null, byUserId('equal', 100), user,
          ).perform();

          expect(ids(records)).toStrictEqual([]);
        }, { user: userScope, address: { field: 'id', operator: 'equal', value: 211 } }, ['user', 'address']));

        it('follows a scope going through relations of its own', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(4);
          const note = models.friend.sequelize.define('note', {
            name: { type: Sequelize.STRING },
            ownerId: { type: Sequelize.INTEGER },
          });
          note.belongsTo(models.friend, { foreignKey: 'friendId', constraints: false });
          models.user.hasMany(note, { foreignKey: 'ownerId', constraints: false });
          await note.sync({ force: true });
          Interface.Schemas.schemas.note = {
            name: 'note',
            idField: 'id',
            primaryKeys: ['id'],
            isCompositePrimary: false,
            fields: [
              { field: 'id', type: 'Number' },
              { field: 'name', type: 'String' },
              { field: 'friend', type: 'Number', reference: 'friend.id' },
            ],
          };
          await models.member.bulkCreate([{ id: 301, name: 'Ann' }, { id: 302, name: 'Bob' }]);
          await models.membership.bulkCreate([
            { type: 'gold', memberId: 301 }, { type: 'silver', memberId: 302 },
          ]);
          await models.friend.bulkCreate([
            { id: 401, name: 'Cid', memberId: 301 }, { id: 402, name: 'Dee', memberId: 302 },
          ]);
          await note.bulkCreate([
            { id: 1, friendId: 401, ownerId: 100 }, { id: 2, friendId: 402, ownerId: 100 },
          ]);
          const paramsBy = (value) => ({
            ...baseParams,
            fields: { note: 'id,name,friend', friend: 'name' },
            page: { number: '1', size: '30' },
            filters: JSON.stringify({ field: 'friend:memberId', operator: 'equal', value }),
          });
          const notesBy = async (value) => {
            const getter = new ResourcesGetter(note, null, paramsBy(value), user);
            const [records] = await getter.perform();
            return ids(records);
          };
          const notesOfUserBy = async (value) => {
            const [records] = await new HasManyGetter(models.user, note, null, {
              ...paramsBy(value), recordId: '100', associationName: 'notes',
            }, user).perform();
            return ids(records);
          };

          expect(await notesBy(302)).toStrictEqual([]);
          expect(await notesBy(301)).toStrictEqual([1]);
          expect(await notesOfUserBy(302)).toStrictEqual([]);
          expect(await notesOfUserBy(301)).toStrictEqual([1]);
        }, { member: { field: 'membership:type', operator: 'equal', value: 'gold' } }, ['member']));

        it('applies the scope of the listed collection to the key as stored', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);

          const [records] = await new ResourcesGetter(invoice, null, invoiceParams, user).perform();

          expect(ids(records)).toStrictEqual([2]);
        }, { user: userScope, invoice: userIdIs('equal', 201) }));

        it.each([
          ['address:CITY', 'address.CITY'],
          ['NAME', 'NAME'],
          ['address:unknown', 'address.unknown'],
          ['unknown:name', 'unknown.name'],
        ])('accepts only the names the models hold in a filter and a sort, not %s nor %s', (field, sort) => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);

          await expect(listBy(invoice, { field, operator: 'equal', value: 'Nice' }, invoiceParams))
            .rejects.toMatchObject({ status: 422 });
          const sorted = new ResourcesGetter(invoice, null, { ...invoiceParams, sort }, user);
          await expect(sorted.perform()).rejects.toMatchObject({ status: 422 });
        }));

        it('filters on a smart relationship through its own filter', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);
          Interface.Schemas.schemas.invoice.fields.push({
            field: 'smartAddress',
            type: 'String',
            reference: 'address.id',
            isVirtual: true,
            filter: ({ condition }) => ({ addressId: condition.value }),
          });

          expect(await listBy(invoice, { field: 'smartAddress:city', operator: 'equal', value: 211 }))
            .toStrictEqual([2]);
        }));

        it('reads a relation named like a smart field by the names its collection holds', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);
          Interface.Schemas.schemas.invoice.fields.push({ field: 'address', isVirtual: true });

          await expect(listBy(invoice, { field: 'address:USERID', operator: 'equal', value: 100 }))
            .rejects.toMatchObject({ status: 422 });
        }));

        it('reads names as before when no scope applying to related records can reach them', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          const queryOptions = new QueryOptions(invoice);
          await queryOptions.applyRelatedScopes(user, baseParams.timezone);

          expect(await queryOptions.filterByConditionTree(
            { field: 'address:CITY', operator: 'equal', value: 'Nice' }, baseParams.timezone,
          )).toBeUndefined();
          expect(await queryOptions.sort('NAME')).toBeUndefined();
        }, { user: userScope }, []));

        it('accepts a path in a column only when that column holds JSON', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(4);
          const invoice = await defineInvoices(models);
          invoice.rawAttributes.meta = { type: new Sequelize.JSON(), field: 'meta_column' };
          const queryOptions = new QueryOptions(invoice);
          await queryOptions.applyRelatedScopes(user, baseParams.timezone);
          const filterOn = (field) => queryOptions.filterByConditionTree(
            { field, operator: 'equal', value: 'Nice' }, baseParams.timezone,
          );

          expect(await filterOn('meta.city')).toBeUndefined();
          await expect(filterOn('meta_column.city')).rejects.toMatchObject({ status: 422 });
          await expect(filterOn('address.city')).rejects.toMatchObject({ status: 422 });
          await expect(filterOn('name.city')).rejects.toMatchObject({ status: 422 });
        }));

        it('reads a condition by its aggregator, as the filters parser does', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);

          expect(await listBy(invoice, { ...userIdIs('blank', null), conditions: [] }))
            .toStrictEqual([2, 3, 4, 5]);
          expect(await listBy(models.address, {
            field: 'userId', operator: 'blank', value: null, conditions: [],
          })).toStrictEqual([104, 210, 211, 212]);
        }));

        // A ticket names its assignee by one key, which a team outside any scope may share. Its
        // visit holds the ticket through a has-one under an alias.
        async function defineTickets(models) {
          const { sequelize } = models.user;
          const team = sequelize.define('team2', { name: { type: Sequelize.STRING } });
          const visit = sequelize.define('visit', { name: { type: Sequelize.STRING } });
          const ticket = sequelize.define('ticket', {
            name: { type: Sequelize.STRING },
            visitId: { type: Sequelize.INTEGER },
            assigneeId: { type: Sequelize.INTEGER },
            reviewerId: { type: Sequelize.INTEGER },
          });
          ticket.belongsTo(team, { as: 'assignedTeam', foreignKey: 'assigneeId', constraints: false });
          ticket.belongsTo(models.user, { as: 'assignee', foreignKey: 'assigneeId', constraints: false });
          ticket.belongsTo(models.user, { as: 'reviewer', foreignKey: 'reviewerId', constraints: false });
          visit.hasOne(ticket, { as: 'mainTicket', foreignKey: 'visitId', constraints: false });
          await team.sync({ force: true });
          await visit.sync({ force: true });
          await ticket.sync({ force: true });
          const schemaOf = (name, fields) => ({
            name, idField: 'id', primaryKeys: ['id'], isCompositePrimary: false, fields,
          });
          Interface.Schemas.schemas.ticket = schemaOf('ticket', [
            { field: 'id', type: 'Number' }, { field: 'name', type: 'String' },
          ]);
          Interface.Schemas.schemas.visit = schemaOf('visit', [
            { field: 'id', type: 'Number' }, { field: 'name', type: 'String' },
            { field: 'mainTicket', type: 'Number', reference: 'ticket.id' },
          ]);
          await visit.bulkCreate([{ id: 1 }, { id: 2 }, { id: 3 }]);
          await ticket.bulkCreate([
            {
              id: 1, visitId: 1, assigneeId: 100, reviewerId: 201,
            },
            {
              id: 2, visitId: 2, assigneeId: 201, reviewerId: 100,
            },
          ]);
          return { ticket, visit };
        }
        const keyIs = (field, value) => ({ field, operator: 'equal', value });

        // Both collections a ticket's assignee key names have a scope: users show 100, teams 201.
        const bothScopes = [
          { user: userScope, team2: { field: 'name', operator: 'equal', value: 'west' } },
          ['user', 'team2'],
        ];
        async function defineTeams({ sequelize }) {
          const { team2 } = sequelize.models;
          Interface.Schemas.schemas.team2 = {
            name: 'team2',
            idField: 'id',
            primaryKeys: ['id'],
            isCompositePrimary: false,
            fields: [{ field: 'id', type: 'Number' }, { field: 'name', type: 'String' }],
          };
          await team2.bulkCreate([{ id: 100, name: 'east' }, { id: 201, name: 'west' }]);
          return team2;
        }

        it('reads a key two relations share through the one whose scope applies', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(4);
          const { ticket, visit } = await defineTickets(models);

          expect(await listBy(ticket, keyIs('assigneeId', 201))).toStrictEqual([]);
          expect(await listBy(ticket, keyIs('assigneeId', 100))).toStrictEqual([1]);
          expect(await listBy(visit, keyIs('mainTicket:assigneeId', 201))).toStrictEqual([]);
          expect(await listBy(visit, keyIs('mainTicket:assigneeId', 100))).toStrictEqual([1]);
        }));

        it('reads a key two relations share as empty unless the scopes of both show it', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(4);
          const { visit } = await defineTickets(models);
          const team2 = await defineTeams(visit);
          const key = 'mainTicket:assigneeId';

          expect(await listBy(visit, keyIs(key, 201))).toStrictEqual([]);
          expect(await listBy(visit, { field: key, operator: 'blank', value: null }))
            .toStrictEqual([1, 2, 3]);
          await team2.update({ name: 'west' }, { where: { id: 100 } });
          expect(await listBy(visit, keyIs(key, 100))).toStrictEqual([1]);

          models.user.addScope('defaultScope', { where: { primaryId: 101 } }, { override: true });
          const keyed = await listBy(visit, keyIs(key, 100));
          models.user.addScope('defaultScope', {}, { override: true });
          expect(keyed).toStrictEqual([1]);
        }, ...bothScopes));

        it('filters on a key two relations of the collection share as both serve it', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(14);
          const { ticket } = await defineTickets(models);
          const team2 = await defineTeams(ticket);
          const listByKey = (operator, value) => listBy(ticket, { field: 'assigneeId', operator, value });
          Interface.Schemas.schemas.ticket.fields.push({ field: 'assigneeId', type: 'Number' });
          const [served] = await new ResourcesGetter(ticket, null, {
            ...baseParams, fields: { ticket: 'id,assigneeId' }, page: { number: '1', size: '30' },
          }, user).perform();
          expect(served.map(({ assigneeId }) => assigneeId)).toStrictEqual([null, null]);

          expect(await listByKey('equal', 201)).toStrictEqual([]);
          expect(await listByKey('equal', 100)).toStrictEqual([]);
          expect(await listByKey('blank', null)).toStrictEqual([1, 2]);
          expect(await listByKey('equal', null)).toStrictEqual([1, 2]);
          expect(await listByKey('present', null)).toStrictEqual([]);

          await team2.update({ name: 'west' }, { where: { id: 100 } });
          expect(await listByKey('equal', 100)).toStrictEqual([1]);
          expect(await listByKey('in', '100,201')).toStrictEqual([1]);
          expect(await listByKey('not_equal', 5)).toStrictEqual([1]);
          expect(await listByKey('not', 5)).toStrictEqual([1]);
          expect(await listByKey('less_than', 500)).toStrictEqual([1]);
          expect(await listByKey('present', null)).toStrictEqual([1]);
          expect(await listByKey('blank', null)).toStrictEqual([2]);
          // Each relation still serves its own record.
          expect(await listBy(ticket, keyIs('assignedTeam:name', 'west'))).toStrictEqual([1, 2]);
        }, ...bothScopes));

        it('sorts on a key two relations of the collection share as both serve it', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(8);
          const { ticket } = await defineTickets(models);
          const team2 = await defineTeams(ticket);
          await team2.update({ name: 'west' }, { where: { id: 100 } });
          await team2.create({ id: 50, name: 'west' });
          await ticket.create({ id: 3, assigneeId: 50 });
          await ticket.update({ reviewerId: 100 }, { where: {} });
          models.user.hasMany(ticket, { as: 'reviews', foreignKey: 'reviewerId', constraints: false });
          const sortedBy = async (sort) => {
            const params = { ...baseParams, page: { number: '1', size: '30' }, sort };
            const [listed] = await new ResourcesGetter(ticket, null, params, user).perform();
            const [related] = await new HasManyGetter(models.user, ticket, null, {
              ...params, recordId: '100', associationName: 'reviews',
            }, user).perform();
            return [ids(listed), ids(related)];
          };

          const lists = [...await sortedBy('assigneeId,id'), ...await sortedBy('-assigneeId,id')];
          lists.forEach((list) => {
            // Only the first ticket has a key to read: the others stay together, by id.
            expect(list.filter((id) => id !== 1)).toStrictEqual([2, 3]);
            expect([0, 2]).toContain(list.indexOf(1));
          });
        }, ...bothScopes));

        it('aggregates a key two relations of the collection share as both serve it', () => withRelatedScopes(async ({ models, options }) => {
          expect.assertions(5);
          const { ticket } = await defineTickets(models);
          const team2 = await defineTeams(ticket);
          Interface.Schemas.schemas.ticket.fields.push({ field: 'createdAt', type: 'Date' });
          await ticket.update({ name: 'open' }, { where: {} });
          const statOf = (Getter, aggregator, params) => new Getter(ticket, {
            ...baseParams,
            sourceCollectionName: 'ticket',
            aggregator,
            aggregateFieldName: 'assigneeId',
            filter: null,
            ...params,
          }, options, user).perform();
          const valueOf = async (aggregator) => Number(
            (await statOf(ValueStatGetter, aggregator)).value.countCurrent,
          );

          expect(await valueOf('Count')).toBe(0);
          await team2.update({ name: 'west' }, { where: { id: 100 } });
          expect(await valueOf('Count')).toBe(1);
          expect(await valueOf('Max')).toBe(100);

          const pie = await statOf(PieStatGetter, 'Max', { groupByFieldName: 'name' });
          expect(pie.value.map(({ key, value }) => [key, Number(value)])).toStrictEqual([['open', 100]]);
          const line = await statOf(LineStatGetter, 'Max', { groupByFieldName: 'createdAt', timeRange: 'Day' });
          expect(line.value.map(({ values }) => Number(values.value))).toStrictEqual([100]);
        }, ...bothScopes));

        it('reads two keys of one related record in the same request', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const { visit } = await defineTickets(models);

          expect(await listBy(visit, {
            aggregator: 'or',
            conditions: [
              keyIs('mainTicket:assigneeId', 201), keyIs('mainTicket:reviewerId', 100),
            ],
          })).toStrictEqual([2]);
        }));

        it('sorts and serves a key held under an alias by a has-one record', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const { visit } = await defineTickets(models);
          const [records] = await new ResourcesGetter(visit, null, {
            ...baseParams,
            fields: { visit: 'id,mainTicket', mainTicket: 'assigneeId' },
            page: { number: '1', size: '30' },
            sort: '-mainTicket.assigneeId,id',
          }, user).perform();

          expect(ids(records).filter((id) => id !== 1)).toStrictEqual([2, 3]);
          expect(records.map(({ mainTicket }) => mainTicket?.assigneeId ?? null)
            .filter((key) => key !== null)).toStrictEqual([100]);
        }));

        it('follows a composite-key collection whose scope goes through a relation', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(4);
          const { wallet } = await defineCards(models);
          const pocket = wallet.sequelize.define('pocket', {
            name: { type: Sequelize.STRING },
            ownerId: { type: Sequelize.INTEGER },
          });
          pocket.belongsTo(wallet, { foreignKey: 'walletId', constraints: false });
          models.user.hasMany(pocket, { foreignKey: 'ownerId', constraints: false });
          await pocket.sync({ force: true });
          Interface.Schemas.schemas.pocket = {
            name: 'pocket',
            idField: 'id',
            primaryKeys: ['id'],
            isCompositePrimary: false,
            fields: [
              { field: 'id', type: 'Number' },
              { field: 'name', type: 'String' },
              { field: 'wallet', type: 'Number', reference: 'wallet.id' },
            ],
          };
          await pocket.bulkCreate([
            { id: 1, walletId: 1, ownerId: 100 }, { id: 2, walletId: 2, ownerId: 100 },
          ]);
          const pocketsOfUserBy = async (value) => {
            const [records] = await new HasManyGetter(models.user, pocket, null, {
              ...baseParams,
              recordId: '100',
              associationName: 'pockets',
              filters: JSON.stringify(keyIs('wallet:cardA', value)),
            }, user).perform();
            return ids(records);
          };

          expect(await listBy(pocket, keyIs('wallet:cardA', 1))).toStrictEqual([1]);
          expect(await listBy(pocket, keyIs('wallet:cardA', 2))).toStrictEqual([]);
          expect(await pocketsOfUserBy(1)).toStrictEqual([1]);
          expect(await pocketsOfUserBy(2)).toStrictEqual([]);
        }, { card: cardScope }, ['card']));

        it('reads a key pointing at a primary key stored under another column name', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const { sequelize } = models.user;
          const depot = sequelize.define('depot', {
            depotId: { type: Sequelize.INTEGER, primaryKey: true, field: 'depot_ref' },
            name: { type: Sequelize.STRING },
          });
          const crate = sequelize.define('crate', { name: { type: Sequelize.STRING } });
          const parcel = sequelize.define('parcel', { name: { type: Sequelize.STRING } });
          crate.belongsTo(depot, { foreignKey: 'depotId', constraints: false });
          parcel.belongsTo(crate, { foreignKey: 'crateId', constraints: false });
          await depot.sync({ force: true });
          await crate.sync({ force: true });
          await parcel.sync({ force: true });
          const schemaOf = (name, idField, fields) => ({
            name, idField, primaryKeys: [idField], isCompositePrimary: false, fields,
          });
          Interface.Schemas.schemas.depot = schemaOf('depot', 'depotId', [
            { field: 'depotId', type: 'Number', columnName: 'depot_ref' }, { field: 'name', type: 'String' },
          ]);
          Interface.Schemas.schemas.crate = schemaOf('crate', 'id', [{ field: 'id', type: 'Number' }]);
          Interface.Schemas.schemas.parcel = schemaOf('parcel', 'id', [
            { field: 'id', type: 'Number' }, { field: 'crate', type: 'Number', reference: 'crate.id' },
          ]);
          await depot.bulkCreate([{ depotId: 1, name: 'shown' }, { depotId: 2, name: 'other' }]);
          await crate.bulkCreate([{ id: 1, depotId: 1 }, { id: 2, depotId: 2 }]);
          await parcel.bulkCreate([{ id: 1, crateId: 1 }, { id: 2, crateId: 2 }]);

          expect(await listBy(parcel, keyIs('crate:depotId', 1))).toStrictEqual([1]);
          expect(await listBy(parcel, keyIs('crate:depotId', 2))).toStrictEqual([]);
        }, { depot: { field: 'name', operator: 'equal', value: 'shown' } }, ['depot']));

        it('filters on a related key that is part of the primary key as stored', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const { sequelize } = models.user;
          const badge = sequelize.define('badge', {
            userId: { type: Sequelize.INTEGER, primaryKey: true },
          });
          const scan = sequelize.define('scan', { name: { type: Sequelize.STRING } });
          badge.belongsTo(models.user, { foreignKey: 'userId', constraints: false });
          scan.belongsTo(badge, { foreignKey: 'badgeId', constraints: false });
          await badge.sync({ force: true });
          await scan.sync({ force: true });
          Interface.Schemas.schemas.badge = {
            name: 'badge',
            idField: 'userId',
            primaryKeys: ['userId'],
            isCompositePrimary: false,
            fields: [{ field: 'userId', type: 'Number' }],
          };
          Interface.Schemas.schemas.scan = {
            name: 'scan',
            idField: 'id',
            primaryKeys: ['id'],
            isCompositePrimary: false,
            fields: [
              { field: 'id', type: 'Number' },
              { field: 'badge', type: 'Number', reference: 'badge.userId' },
            ],
          };
          await badge.create({ userId: 201 });
          await scan.create({ id: 1, badgeId: 201 });

          expect(await listBy(scan, keyIs('badge:userId', 201))).toStrictEqual([1]);
        }));

        it('filters on a related primary key named by its column as stored', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const { sequelize } = models.user;
          const badge = sequelize.define('badge', {
            userId: { type: Sequelize.INTEGER, primaryKey: true, field: 'user_id' },
          });
          const scan = sequelize.define('scan', { name: { type: Sequelize.STRING } });
          badge.belongsTo(models.user, { foreignKey: 'userId', constraints: false });
          scan.belongsTo(badge, { foreignKey: 'badgeId', constraints: false });
          await badge.sync({ force: true });
          await scan.sync({ force: true });
          Interface.Schemas.schemas.badge = {
            name: 'badge',
            idField: 'userId',
            primaryKeys: ['userId'],
            isCompositePrimary: false,
            fields: [{ field: 'userId', type: 'Number', columnName: 'user_id' }],
          };
          Interface.Schemas.schemas.scan = {
            name: 'scan',
            idField: 'id',
            primaryKeys: ['id'],
            isCompositePrimary: false,
            fields: [
              { field: 'id', type: 'Number' },
              { field: 'badge', type: 'Number', reference: 'badge.userId' },
            ],
          };
          await badge.create({ userId: 201 });
          await scan.create({ id: 1, badgeId: 201 });

          expect(await listBy(scan, keyIs('badge:user_id', 201))).toStrictEqual([1]);
          expect(await listBy(scan, { field: 'badge:user_id', operator: 'blank', value: null }))
            .toStrictEqual([]);
        }));

        it('lists the key a request names as the relation is served', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);
          const params = {
            ...invoiceParams, sort: 'id', fields: { invoice: 'id,address', address: 'userId' },
          };

          const [records] = await new ResourcesGetter(invoice, null, params, user).perform();

          expect(records.map(({ address }) => address && address.userId))
            .toStrictEqual([100, null, null, null, null]);
        }));

        it('reads the key a request names on one record as the list does', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          const params = {
            ...invoiceParams, fields: { invoice: 'id,address', address: 'userId' }, recordId: 3,
          };

          const record = await new ResourceGetter(invoice, params, user).perform();
          const options = { redactRelatedRecords: false };
          const stored = await new ResourceGetter(invoice, params, user, options).perform();

          expect(record.address.userId).toBeNull();
          expect(stored.address.userId).toBe(50);
        }));

        it('exports the key a request names as the relation is served', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(1);
          const invoice = await defineInvoices(models);
          const params = { ...baseParams, fields: { invoice: 'id,address', address: 'userId' } };
          const rows = [];

          const exporter = new ResourcesExporter(invoice, null, params, null, user);
          await exporter.perform(async (records) => {
            rows.push(...records.map(({ id, address }) => [Number(id), address?.userId ?? null]));
          });

          expect(rows.sort(([a], [b]) => a - b))
            .toStrictEqual([[1, 100], [2, null], [3, null], [4, null], [5, null]]);
        }));

        it('filters on the key as the relation is served and reads it as stored for code calling the getter itself', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          const fields = { invoice: 'id,address', address: 'userId' };
          const list = async (params) => {
            const [records] = await new ResourcesGetter(
              invoice, null, { ...params, fields }, user, { redactRelatedRecords: false },
            ).perform();
            return records;
          };

          const all = await list({ ...byUserId('equal', 201), filters: undefined });

          expect(ids(await list(byUserId('equal', 201)))).toStrictEqual([]);
          expect(all.find(({ id }) => id === 2).address.userId).toBe(201);
        }));

        it('empties on a copy the key a served related record holds', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(3);
          const invoice = await defineInvoices(models);
          const [records] = await new ResourcesGetter(
            invoice, null, { ...baseParams, fields: { invoice: 'id,address', address: 'userId' }, sort: 'id' }, user, { redactRelatedRecords: false },
          ).perform();

          const served = await redactCopies(invoice, records, user, baseParams);

          const keys = (list) => list.map(({ address }) => address?.userId ?? null);
          expect(keys(served)).toStrictEqual([100, null, null, null, null]);
          expect(keys(records)).toStrictEqual([100, 201, 50, null, null]);
          expect(served[0]).toBe(records[0]);
        }));

        it('reads the key as stored when the scope does not apply to related records', () => withRelatedScopes(async ({ models }) => {
          expect.assertions(2);
          const invoice = await defineInvoices(models);
          const params = {
            ...byUserId('equal', 201), fields: { invoice: 'id,address', address: 'userId' },
          };

          const [records] = await new ResourcesGetter(invoice, null, params, user).perform();

          expect(ids(records)).toStrictEqual([2]);
          expect(records[0].address.userId).toBe(201);
        }, { user: userScope }, []));
      });
    });
  });
});
