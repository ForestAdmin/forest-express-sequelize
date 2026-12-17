import Sequelize from 'sequelize';
import Interface, { scopeManager } from 'forest-express';
import HasManyGetter from '../../src/services/has-many-getter';
import redactRelatedRecords, { readAsStored, redactCopies } from '../../src/services/related-record-scopes';
import ResourceGetter from '../../src/services/resource-getter';
import ResourceUpdater from '../../src/services/resource-updater';
import ResourcesExporter from '../../src/services/resources-exporter';
import ResourcesGetter from '../../src/services/resources-getter';

describe('services > related record scopes', () => {
  // Sequelize is created here without connection to a database
  const sequelize = new Sequelize({ dialect: 'postgres' });
  const Account = sequelize.define('accounts', { organization: Sequelize.STRING });
  const Holder = sequelize.define('holders', { region: Sequelize.STRING });
  const Card = sequelize.define('cards', { panLast4: Sequelize.STRING });
  const Owner = sequelize.define('owners', {});
  const Organization = sequelize.define('organizations', { name: Sequelize.STRING });
  Account.belongsTo(Organization, { as: 'tenant' });
  Card.belongsTo(Account, { as: 'account' });
  Card.belongsTo(Holder, { as: 'holder' });
  Owner.hasMany(Card, { as: 'cards' });

  const cardIncludes = [{ model: Account, as: 'account' }, { model: Holder, as: 'holder' }];
  const user = { id: 1, renderingId: 1 };
  const timezone = 'Europe/Paris';
  const fields = { cards: 'id,panLast4,account,holder', account: 'id', holder: 'id' };
  const accountScope = { field: 'organization', operator: 'equal', value: 'own' };

  const schema = (name, ownFields) => ({
    name,
    idField: 'id',
    primaryKeys: ['id'],
    fields: [{ field: 'id', type: 'Number', columnName: 'id' }, ...ownFields],
  });

  function buildCards() {
    return [
      { id: 1, account: { id: 10 }, holder: { id: 20 } },
      { id: 2, account: { id: 11 }, holder: { id: 21 } },
      { id: 3, account: null, holder: { id: 20 } },
    ].map((values) => Card.build(values, { include: cardIncludes }));
  }

  const relatedIds = (records) => records.map((record) => [
    record.id, record.account?.id ?? null, record.holder?.id ?? null,
  ]);

  // forest-express exposes the flag lookup from the release that follows this change.
  if (!scopeManager.scopeAppliesToRelatedRecords) {
    scopeManager.scopeAppliesToRelatedRecords = async () => false;
  }

  function setup({ flagged, scope = accountScope }) {
    // Assigned in place: forest-express resolves nested smart fields through the same object.
    Interface.Schemas.schemas = {
      cards: schema('cards', [
        { field: 'panLast4', type: 'String', columnName: 'panLast4' },
        { field: 'account', type: 'Number', reference: 'accounts.id' },
        { field: 'holder', type: 'Number', reference: 'holders.id' },
      ]),
      accounts: schema('accounts', [
        { field: 'organization', type: 'String', columnName: 'organization' },
        { field: 'tenant', type: 'Number', reference: 'organizations.id' },
      ]),
      organizations: schema('organizations', [{ field: 'name', type: 'String', columnName: 'name' }]),
      holders: schema('holders', [{ field: 'region', type: 'String', columnName: 'region' }]),
      owners: schema('owners', [{ field: 'cards', type: ['Number'], reference: 'cards.id' }]),
    };

    jest.spyOn(scopeManager, 'getScopeForUser').mockImplementation(async (_user, collectionName) => (
      collectionName === 'accounts' ? JSON.stringify(scope) : null
    ));
    jest.spyOn(scopeManager, 'scopeAppliesToRelatedRecords')
      .mockImplementation(async (_user, collectionName) => flagged.includes(collectionName));
    jest.spyOn(Account, 'findAll').mockResolvedValue([Account.build({ id: 10 })]);
    jest.spyOn(Holder, 'findAll').mockResolvedValue([]);
  }

  describe('when the related collection scope is flagged', () => {
    it('empties a related record outside the scope on list and keeps the row', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      jest.spyOn(Card, 'findAll').mockResolvedValue(buildCards());

      const [records] = await new ResourcesGetter(Card, {}, { timezone, fields }, user).perform();

      expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, null, 21], [3, null, 20]]);
      expect(records[1].toJSON().account).toBeNull();
      expect(Account.findAll).toHaveBeenCalledTimes(1);
      const [{ where, attributes }] = Account.findAll.mock.calls[0];
      expect(attributes).toStrictEqual(['id']);
      expect(where).toStrictEqual({ id: [10, 11], organization: { [Sequelize.Op.eq]: 'own' } });
      expect(Holder.findAll).not.toHaveBeenCalled();
      jest.restoreAllMocks();
    });

    it('empties a related record outside the scope on get and still returns the record', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      jest.spyOn(Card, 'findOne').mockResolvedValue(buildCards()[1]);

      const record = await new ResourceGetter(Card, { recordId: 2, timezone }, user).perform();

      expect(relatedIds([record])).toStrictEqual([[2, null, 21]]);
      jest.restoreAllMocks();
    });

    it('empties a related record outside the scope on related list', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const owner = Owner.build({ id: 1, cards: [] }, { include: [{ model: Card, as: 'cards' }] });
      owner.cards = buildCards();
      jest.spyOn(Owner, 'findOne').mockResolvedValue(owner);
      const params = {
        timezone, fields, associationName: 'cards', recordId: 1,
      };

      const [records] = await new HasManyGetter(Owner, Card, {}, params, user).perform();

      expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, null, 21], [3, null, 20]]);
      jest.restoreAllMocks();
    });

    it('empties a related record outside the scope in each CSV batch', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      jest.spyOn(Card, 'findAll').mockResolvedValue(buildCards());
      const batches = [];

      await new ResourcesExporter(Card, {}, { timezone, fields }, null, user)
        .perform(async (records) => { batches.push(relatedIds(records)); });

      expect(batches).toStrictEqual([[[1, 10, 20], [2, null, 21], [3, null, 20]]]);
      jest.restoreAllMocks();
    });
  });

  it('checks a scope that reaches through a relation of the related collection', async () => {
    expect.hasAssertions();
    setup({ flagged: ['accounts'], scope: { field: 'tenant:name', operator: 'equal', value: 'own' } });
    jest.spyOn(Card, 'findAll').mockResolvedValue(buildCards());

    const [records] = await new ResourcesGetter(Card, {}, { timezone, fields }, user).perform();

    expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, null, 21], [3, null, 20]]);
    const [{ where, include }] = Account.findAll.mock.calls[0];
    expect(where).toStrictEqual({ id: [10, 11], '$tenant.name$': { [Sequelize.Op.eq]: 'own' } });
    expect(include).toStrictEqual([expect.objectContaining({ as: 'tenant' })]);
    jest.restoreAllMocks();
  });

  it('serves related records as before when their scope is not flagged', async () => {
    expect.hasAssertions();
    setup({ flagged: [] });
    jest.spyOn(Card, 'findAll').mockResolvedValue(buildCards());

    const [records] = await new ResourcesGetter(Card, {}, { timezone, fields }, user).perform();

    expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, 11, 21], [3, null, 20]]);
    expect(Account.findAll).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  describe('when the caller asks for the related records as stored', () => {
    it('serves them unchanged on list', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      jest.spyOn(Card, 'findAll').mockResolvedValue(buildCards());

      const [records] = await new ResourcesGetter(
        Card, {}, { timezone, fields }, user, { redactRelatedRecords: false },
      ).perform();

      expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, 11, 21], [3, null, 20]]);
      expect(Account.findAll).not.toHaveBeenCalled();
      jest.restoreAllMocks();
    });

    it('serves them unchanged on get', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      jest.spyOn(Card, 'findOne').mockResolvedValue(buildCards()[1]);

      const record = await new ResourceGetter(
        Card, { recordId: 2, timezone }, user, { redactRelatedRecords: false },
      ).perform();

      expect(relatedIds([record])).toStrictEqual([[2, 11, 21]]);
      jest.restoreAllMocks();
    });
  });

  describe('when the scope of a related collection cannot be checked', () => {
    it('serves that related record empty instead of failing the request', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      scopeManager.scopeAppliesToRelatedRecords.mockRejectedValue(new Error('server unreachable'));
      jest.spyOn(Card, 'findOne').mockResolvedValue(buildCards()[0]);

      const record = await new ResourceGetter(Card, { recordId: 1, timezone }, user).perform();

      expect(relatedIds([record])).toStrictEqual([[1, null, null]]);
      jest.restoreAllMocks();
    });

    it('still answers an update that was saved', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      Account.findAll.mockRejectedValue(new Error('invalid scope'));
      const [saved] = buildCards();
      jest.spyOn(saved, 'validate').mockResolvedValue();
      jest.spyOn(saved, 'save').mockResolvedValue(saved);
      jest.spyOn(Card, 'findOne').mockResolvedValue(saved);

      const record = await new ResourceUpdater(
        Card, { recordId: 1, timezone }, { panLast4: '1234' }, user,
      ).perform();

      expect(saved.save).toHaveBeenCalledTimes(1);
      expect(relatedIds([record])).toStrictEqual([[1, null, 20]]);
      jest.restoreAllMocks();
    });
  });

  it('matches a related record with a composite primary key on its raw key values', async () => {
    expect.hasAssertions();
    const Slot = sequelize.define('slots', {
      label: { type: Sequelize.STRING, primaryKey: true },
      startsAt: { type: Sequelize.DATE, primaryKey: true },
    });
    const Booking = sequelize.define('bookings', {});
    Booking.belongsTo(Slot, { as: 'slot', foreignKey: 'slotLabel', targetKey: 'label' });
    const startsAt = new Date('2026-01-01T09:00:00Z');
    const bookings = [
      { id: 1, slot: { label: 'a|b', startsAt } },
      { id: 2, slot: { label: 'c', startsAt } },
    ].map((values) => Booking.build(values, { include: [{ model: Slot, as: 'slot' }] }));
    jest.spyOn(scopeManager, 'scopeAppliesToRelatedRecords').mockResolvedValue(true);
    jest.spyOn(scopeManager, 'getScopeForUser').mockResolvedValue(null);
    jest.spyOn(Slot, 'findAll').mockResolvedValue([Slot.build({ label: 'a|b', startsAt })]);

    await redactRelatedRecords(Booking, bookings, user, timezone);

    expect(bookings.map((booking) => booking.slot?.label ?? null)).toStrictEqual(['a|b', null]);
    expect(Slot.findAll.mock.calls[0][0].where).toStrictEqual({
      [Sequelize.Op.or]: [{ label: 'a|b', startsAt }, { label: 'c', startsAt }],
    });
    jest.restoreAllMocks();
  });

  it('leaves the records given when their model has no primary key to read them again by', async () => {
    expect.hasAssertions();
    const Visit = sequelize.define('visits', { place: Sequelize.STRING });
    Visit.removeAttribute('id');
    const findAll = jest.spyOn(Visit, 'findAll').mockResolvedValue([]);
    const visits = [Visit.build({ place: 'a' }), Visit.build({ place: 'b' })];

    const records = await readAsStored(Visit, visits, {});

    expect(records).toBe(visits);
    expect(findAll).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('keeps a record the second read does not find', async () => {
    expect.hasAssertions();
    const card = Card.build({ id: 1 });
    jest.spyOn(sequelize, 'query').mockResolvedValue([]);

    expect(await readAsStored(Card, [card], {})).toStrictEqual([card]);
    jest.restoreAllMocks();
  });

  it('reads every record again whatever limit the segment sets', async () => {
    expect.hasAssertions();
    const Visit = sequelize.define('visits', { place: Sequelize.STRING }, {
      scopes: { recent: { limit: 2, offset: 1 } },
    });
    const query = jest.spyOn(sequelize, 'query').mockResolvedValue([]);
    const visits = [1, 2, 3].map((id) => Visit.build({ id }));

    await readAsStored(Visit.scope('recent'), visits, {});

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('IN (1, 2, 3)');
    expect(query.mock.calls[0][0]).not.toMatch(/LIMIT|OFFSET/);
    jest.restoreAllMocks();
  });

  describe('when redacting copies', () => {
    const options = { timezone };

    it('copies plain records too', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const records = buildCards().map((card) => card.get({ plain: true }));

      const served = await redactCopies(Card, records, user, options);

      expect(relatedIds(served)).toStrictEqual([[1, 10, 20], [2, null, 21], [3, null, 20]]);
      expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, 11, 21], [3, null, 20]]);
      jest.restoreAllMocks();
    });

    it('empties the related record of a record holding a length', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const Film = sequelize.define('films', { length: Sequelize.INTEGER });
      Film.belongsTo(Account, { as: 'account' });
      const include = cardIncludes.slice(0, 1);
      const film = Film.build({ id: 1, length: 0, account: { id: 11 } }, { include });

      const [served] = await redactCopies(Film, [film], user, options);

      expect(served.account).toBeNull();
      jest.restoreAllMocks();
    });

    it('empties a related record set on the instance alone', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const card = Card.build({ id: 1 });
      card.account = Account.build({ id: 11 });

      const [served] = await redactCopies(Card, [card], user, options);

      expect(served.account).toBeNull();
      expect(card.account.id).toBe(11);
      jest.restoreAllMocks();
    });

    it.each([
      ['an empty timezone', { timezone: '' }, user],
      ['fields given as a list', { timezone, fields: { cards: ['id', 'account'] } }, user],
      ['no options of fields', { timezone, fields: undefined }, user],
    ])('empties the related record with %s', async (_name, given, reader) => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });

      const served = await redactCopies(Card, buildCards(), reader, given);

      expect(relatedIds(served)).toStrictEqual([[1, 10, 20], [2, null, 21], [3, null, 20]]);
      const [{ where }] = Account.findAll.mock.calls[0];
      expect(where).toMatchObject({ organization: { [Sequelize.Op.eq]: 'own' } });
      jest.restoreAllMocks();
    });

    it('empties the relation and warns when its scope cannot be checked', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      scopeManager.getScopeForUser.mockRejectedValue(new Error('Missing required renderingId'));
      const warn = jest.spyOn(Interface.logger, 'warn').mockImplementation();
      const records = buildCards();

      const served = await redactCopies(Card, records, {}, options);

      expect(relatedIds(served)).toStrictEqual([[1, null, 20], [2, null, 21], [3, null, 20]]);
      expect(relatedIds(records)).toStrictEqual([[1, 10, 20], [2, 11, 21], [3, null, 20]]);
      expect(warn.mock.calls).toStrictEqual([[
        'Related accounts records served empty, their scope could not be checked: Missing required renderingId',
      ]]);
      jest.restoreAllMocks();
    });

    it('warns once for a collection whose records and keys cannot be checked', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      scopeManager.getScopeForUser.mockRejectedValue(new Error('server unreachable'));
      const warn = jest.spyOn(Interface.logger, 'warn').mockImplementation();
      const values = { id: 1, accountId: 10, account: { id: 10 } };
      const card = Card.build(values, { include: cardIncludes });

      const [served] = await redactCopies(Card, [card], user, options);

      expect([served.account, served.accountId]).toStrictEqual([null, null]);
      expect(warn).toHaveBeenCalledTimes(1);
      jest.restoreAllMocks();
    });

    it('checks the scopes of the user it is given', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const reader = { id: 2, renderingId: 3 };
      const values = { id: 1, accountId: 11, account: { id: 11 } };
      const card = Card.build(values, { include: cardIncludes });

      await redactCopies(Card, [card], reader, options);

      const { calls } = scopeManager.scopeAppliesToRelatedRecords.mock;
      const readers = [...calls, ...scopeManager.getScopeForUser.mock.calls]
        .map(([given]) => given);
      expect(readers.length).toBeGreaterThan(0);
      expect(readers.every((given) => given === reader)).toBe(true);
      jest.restoreAllMocks();
    });

    it('serves frozen records, emptied on a copy only where needed', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const records = [10, 11].map((id) => Object.freeze({ id, account: Object.freeze({ id }) }));

      const served = await redactCopies(Card, records, user, options);

      expect(served[0]).toBe(records[0]);
      expect(served[1]).toStrictEqual({ id: 11, account: null });
      expect(records[1].account).toStrictEqual({ id: 11 });
      jest.restoreAllMocks();
    });

    it('returns the record given when the relation set on the instance alone is visible', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const card = Card.build({ id: 1 });
      card.account = Account.build({ id: 10 });

      const [served] = await redactCopies(Card, [card], user, options);

      expect(served).toBe(card);
      jest.restoreAllMocks();
    });

    it('empties a relation loaded as null then set on the instance', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const card = Card.build({ id: 1, account: null }, { include: cardIncludes });
      card.account = Account.build({ id: 11 });

      const [served] = await redactCopies(Card, [card], user, options);

      expect([served.account, served.get({ plain: true }).account]).toStrictEqual([null, null]);
      expect(card.account.id).toBe(11);
      jest.restoreAllMocks();
    });

    it('empties a key without running the setter of its model', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const Badge = sequelize.define('badges', {
        accountId: {
          type: Sequelize.INTEGER,
          set(value) { this.setDataValue('accountId', Number(value.toString())); },
        },
      });
      Badge.belongsTo(Account, { as: 'account', foreignKey: 'accountId' });
      const badge = Badge.build({ id: 1, accountId: 11 });

      const [served] = await redactCopies(Badge, [badge], user, options);

      expect([served.accountId, badge.accountId]).toStrictEqual([null, 11]);
      jest.restoreAllMocks();
    });

    it('keeps a visible related record whose key is a string', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const records = [{ id: 1, account: { id: '10' } }, { id: 2, account: { id: '11' } }];

      const served = await redactCopies(Card, records, user, options);

      expect(served.map(({ account }) => account)).toStrictEqual([{ id: '10' }, null]);
      jest.restoreAllMocks();
    });

    it('empties and warns about a related record loaded without its key', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const warn = jest.spyOn(Interface.logger, 'warn').mockImplementation();

      const [served] = await redactCopies(Card, [{ id: 1, account: { organization: 'other' } }], user, options);

      expect(served.account).toBeNull();
      expect(warn.mock.calls).toStrictEqual([[
        'Related accounts records served empty, their scope could not be checked: loaded without their primary key',
      ]]);
      jest.restoreAllMocks();
    });

    it('empties a related record loaded through another one', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const Charge = sequelize.define('charges', {});
      Charge.belongsTo(Card, { as: 'card' });
      const [, card] = buildCards();
      const charge = Charge.build({ id: 1 });
      charge.card = card;

      const [served] = await redactCopies(Charge, [charge], user, options);

      expect([served.card.id, served.card.account, served.card.holder.id])
        .toStrictEqual([2, null, 21]);
      expect(served.card).toBeInstanceOf(Card);
      expect(charge.card).toBe(card);
      expect(card.account.id).toBe(11);
      jest.restoreAllMocks();
    });

    it('follows related records that point back to each other', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const Person = sequelize.define('persons', {});
      Person.belongsTo(Person, { as: 'partner' });
      Person.belongsTo(Account, { as: 'account' });
      const one = { id: 1, account: { id: 10 } };
      const two = { id: 2, account: { id: 11 }, partner: one };
      one.partner = two;

      const [served] = await redactCopies(Person, [one], user, options);

      expect([served.account.id, served.partner.account]).toStrictEqual([10, null]);
      expect(served.partner.partner).toBe(served);
      expect(two.account.id).toBe(11);
      jest.restoreAllMocks();
    });

    it('empties a related record read through a getter of its own', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const account = Account.build({ id: 11 });
      const card = Object.defineProperty({ id: 1 }, 'account', { get: () => account, enumerable: true });

      const [served] = await redactCopies(Card, [card], user, options);

      expect([served.account, card.account]).toStrictEqual([null, account]);
      jest.restoreAllMocks();
    });

    it('serves a copy whose emptied key can be set and saved', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const hiddenCard = Card.build({ id: 2, accountId: 11 });

      const [served] = await redactCopies(Card, [hiddenCard], user, options);
      expect(served.accountId).toBeNull();
      served.accountId = 12;

      expect([served.accountId, served.getDataValue('accountId')]).toStrictEqual([12, 12]);
      expect(served.changed()).toContain('accountId');
      expect(hiddenCard.accountId).toBe(11);
      jest.restoreAllMocks();
    });

    it('empties a key whose getter does not accept null', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const Pass = sequelize.define('passes', {
        accountId: {
          type: Sequelize.INTEGER,
          get() { return this.getDataValue('accountId').toString(); },
        },
      });
      Pass.belongsTo(Account, { as: 'account', foreignKey: 'accountId' });
      const pass = Pass.build({ id: 1, accountId: 11 });

      const [served] = await redactCopies(Pass, [pass], user, options);

      expect([served.accountId, pass.accountId]).toStrictEqual([null, '11']);
      jest.restoreAllMocks();
    });

    it('empties what a related record read through a getter of its class holds', async () => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      const Charge = sequelize.define('charges', {});
      Charge.belongsTo(Card, { as: 'card' });
      const [, card] = buildCards();
      class CustomCharge { get card() { return this.held; } }
      const charge = Object.assign(new CustomCharge(), { id: 1, held: card });

      const [served] = await redactCopies(Charge, [charge], user, options);

      expect([served.card.id, served.card.account]).toStrictEqual([2, null]);
      expect(charge.card.account.id).toBe(11);
      jest.restoreAllMocks();
    });

    it.each(['get', 'value'])('drops from a copy the smart field %s an earlier serialization wrote', async (getter) => {
      expect.hasAssertions();
      setup({ flagged: ['accounts'] });
      Interface.Schemas.schemas.cards.fields.push({
        field: 'accountLabel', type: 'String', isVirtual: true, [getter]: ({ account }) => account?.id,
      });
      const [, card] = buildCards();
      card.accountLabel = 'account 11';

      const [served] = await redactCopies(Card, [card], user, options);

      expect(served.accountLabel).toBeUndefined();
      expect(card.accountLabel).toBe('account 11');
      jest.restoreAllMocks();
    });
  });
});
