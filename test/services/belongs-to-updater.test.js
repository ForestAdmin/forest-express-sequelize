import Sequelize from 'sequelize';
import Interface, { scopeManager } from 'forest-express';
import associationRecord from '../../src/utils/association-record';
import BelongsToUpdater from '../../src/services/belongs-to-updater';

describe('services > belongs-to-updater', () => {
  const params = { timezone: 'Europe/Paris' };

  const buildModelMock = () => {
    // Sequelize is created here without connection to a database
    const sequelize = new Sequelize({ dialect: 'postgres' });

    const Actor = sequelize.define('actor', {
      Id: {
        type: Sequelize.DataTypes.INTEGER,
        primaryKey: true,
      },
    });
    const Author = sequelize.define('author', {
      id: {
        type: Sequelize.DataTypes.INTEGER,
        primaryKey: true,
      },
      name: {
        type: Sequelize.DataTypes.STRING,
        unique: true,
      },
    });
    const Film = sequelize.define('film', {});

    Film.belongsTo(Actor);
    Film.belongsTo(Author, {
      targetKey: 'name',
    });

    return { Actor, Author, Film };
  };

  describe('_getTargetKey', () => {
    describe('when association does not have entry in data', () => {
      it('should return null', async () => {
        expect.assertions(2);

        const { Film, Actor } = buildModelMock();

        const data = {};

        const spy = jest.spyOn(associationRecord, 'get');

        const belongsToUpdater = new BelongsToUpdater(Film, null, null, params, { data });
        const targetKey = await belongsToUpdater._getTargetKey(
          Film.associations[Actor.name],
        );

        expect(spy).not.toHaveBeenCalled();
        expect(targetKey).toBeNil();
      });
    });

    describe('when association does not have value in body', () => {
      it('should return null', async () => {
        expect.assertions(2);

        const { Film, Actor } = buildModelMock();

        const data = { id: null };

        const spy = jest.spyOn(associationRecord, 'get');

        const belongsToUpdater = new BelongsToUpdater(Film, null, null, params, { data });
        const targetKey = await belongsToUpdater._getTargetKey(
          Film.associations[Actor.name],
        );

        expect(spy).not.toHaveBeenCalled();
        expect(targetKey).toBeNil();
      });
    });

    describe('when association target key is the primary key', () => {
      it('should return the body value', async () => {
        expect.assertions(2);

        const { Film, Actor } = buildModelMock();

        const data = { id: 2 };

        const spy = jest.spyOn(associationRecord, 'get');

        const belongsToUpdater = new BelongsToUpdater(Film, null, null, params, { data });
        const targetKey = await belongsToUpdater._getTargetKey(
          Film.associations[Actor.name],
        );

        expect(spy).not.toHaveBeenCalled();
        expect(targetKey).toStrictEqual(2);
      });
    });

    describe('when association target key is not the primary key', () => {
      it('should return the right value', async () => {
        expect.assertions(2);

        const { Film, Author } = buildModelMock();

        const data = { id: 2 };

        const spy = jest.spyOn(associationRecord, 'get').mockResolvedValue({ id: 2, name: 'Scorsese' });

        const belongsToUpdater = new BelongsToUpdater(Film, null, null, params, { data });
        const targetKey = await belongsToUpdater._getTargetKey(
          Film.associations[Author.name],
        );

        expect(spy).toHaveBeenCalledWith(Author, 2);
        expect(targetKey).toStrictEqual('Scorsese');
      });
    });
  });

  describe('has-one replacement under the user scope', () => {
    const user = { id: 1, renderingId: 1 };
    const timezone = 'Europe/Paris';
    const franceOnly = { field: 'country', operator: 'equal', value: 'FR' };
    const inFrance = { country: { [Sequelize.Op.eq]: 'FR' } };

    function setup({
      scope = franceOnly, linked = [], newRecords = [], personCode = 'p-1',
    } = {}) {
      // Sequelize is created here without connection to a database
      const sequelize = new Sequelize({ dialect: 'postgres' });
      const Person = sequelize.define('persons', { code: Sequelize.STRING });
      const Passport = sequelize.define('passports', {
        country: Sequelize.STRING,
        personCode: Sequelize.STRING,
      });
      const Picture = sequelize.define('pictures', {
        ownerId: Sequelize.INTEGER,
        ownerType: Sequelize.STRING,
      });
      const Team = sequelize.define('teams', {});
      Person.hasOne(Passport, { as: 'passport', foreignKey: 'personCode', sourceKey: 'code' });
      Person.hasOne(Picture, {
        as: 'avatar', foreignKey: 'ownerId', constraints: false, scope: { ownerType: 'person' },
      });
      Person.belongsTo(Team, { as: 'team' });
      Passport.belongsTo(Person, { as: 'owner', foreignKey: 'personCode', targetKey: 'code' });

      Interface.Schemas.schemas = {
        passports: {
          name: 'passports',
          idField: 'id',
          primaryKeys: ['id'],
          fields: [
            { field: 'id', type: 'Number', columnName: 'id' },
            { field: 'country', type: 'String', columnName: 'country' },
            {
              field: 'owner', type: 'String', reference: 'persons.code', relationship: 'BelongsTo',
            },
          ],
        },
        persons: {
          name: 'persons',
          idField: 'id',
          primaryKeys: ['id'],
          fields: [
            { field: 'id', type: 'Number', columnName: 'id' },
            { field: 'code', type: 'String', columnName: 'code' },
          ],
        },
        pictures: {
          name: 'pictures',
          idField: 'id',
          primaryKeys: ['id'],
          fields: [{ field: 'id', type: 'Number', columnName: 'id' }],
        },
      };

      const person = Person.build({ id: 1, code: personCode });
      jest.spyOn(Person, 'findByPk').mockResolvedValue(person);
      jest.spyOn(scopeManager, 'getScopeForUser').mockImplementation(async (_user, name) => (
        name === 'passports' && scope ? JSON.stringify(scope) : null
      ));
      const build = (Model) => (values) => Model.build(values);
      jest.spyOn(Passport, 'findAll')
        .mockResolvedValueOnce(linked.map(build(Passport)))
        .mockResolvedValueOnce(newRecords.map(build(Passport)));
      const save = jest.spyOn(Sequelize.Model.prototype, 'save')
        .mockImplementation(async function saved() { return this; });
      // The prototype spy outlives each test, unlike the models built here.
      save.mockClear();
      const setter = jest.spyOn(person, 'setPassport').mockResolvedValue();

      return {
        Person, Passport, Picture, Team, person, save, setter,
      };
    }

    const perform = (Person, associationName, id, scopeContext = { user, timezone }) =>
      new BelongsToUpdater(
        Person,
        null,
        {},
        { recordId: '1', associationName },
        { data: id === null ? null : { id } },
        scopeContext,
      ).perform();

    const queried = (where) => ({ where, include: undefined });

    const savedValues = (save, field) => save.mock.instances
      .map((instance) => [instance.id, instance[field]]);

    it('tells forest-express it restricts a has-one write to the scope', () => {
      expect.hasAssertions();
      expect(BelongsToUpdater.restrictsHasOneToScope).toBe(true);
    });

    it('unlinks only the in-scope records linked to the parent, then links the new one', async () => {
      expect.hasAssertions();
      const { Person, Passport, save } = setup({
        linked: [{ id: 10, country: 'FR', personCode: 'p-1' }],
        newRecords: [{ id: 11, country: 'FR', personCode: null }],
      });

      await perform(Person, 'passport', '11');

      expect(Passport.findAll.mock.calls).toStrictEqual([
        [queried({ [Sequelize.Op.and]: [{ personCode: 'p-1' }, { id: { [Sequelize.Op.ne]: '11' } }], ...inFrance })],
        [queried({ id: '11', ...inFrance })],
      ]);
      expect(scopeManager.getScopeForUser).toHaveBeenCalledWith(user, 'passports', true);
      expect(savedValues(save, 'personCode')).toStrictEqual([[10, null], [11, 'p-1']]);
    });

    it('saves the link without a field list, so the columns a save hook changes are saved too', async () => {
      expect.hasAssertions();
      const { Person, save } = setup({
        linked: [{ id: 10, country: 'FR', personCode: 'p-1' }],
        newRecords: [{ id: 11, country: 'FR', personCode: null }],
      });

      await perform(Person, 'passport', '11');

      expect(save.mock.calls).toStrictEqual([[{ fields: ['personCode'] }], []]);
    });

    it('links the new record when no in-scope record is linked to the parent', async () => {
      expect.hasAssertions();
      const { Person, save } = setup({
        linked: [],
        newRecords: [{ id: 11, country: 'FR', personCode: null }],
      });

      await perform(Person, 'passport', '11');

      expect(savedValues(save, 'personCode')).toStrictEqual([[11, 'p-1']]);
    });

    it('links nothing when the new record is outside the scope', async () => {
      expect.hasAssertions();
      const { Person, save } = setup({
        linked: [{ id: 10, country: 'FR', personCode: 'p-1' }],
        newRecords: [],
      });

      await perform(Person, 'passport', '11');

      expect(savedValues(save, 'personCode')).toStrictEqual([[10, null]]);
    });

    it('unlinks every in-scope record and links nothing when the body has no record', async () => {
      expect.hasAssertions();
      const { Person, Passport, save } = setup({
        linked: [{ id: 10, country: 'FR', personCode: 'p-1' }],
      });

      await perform(Person, 'passport', null);

      expect(Passport.findAll).toHaveBeenCalledTimes(1);
      expect(Passport.findAll.mock.calls[0]).toStrictEqual([queried({ personCode: 'p-1', ...inFrance })]);
      expect(savedValues(save, 'personCode')).toStrictEqual([[10, null]]);
    });

    it('writes nothing when the new record is already the one linked', async () => {
      expect.hasAssertions();
      const { Person, Passport, save } = setup({
        linked: [],
        newRecords: [{ id: 11, country: 'FR', personCode: 'p-1' }],
      });

      await perform(Person, 'passport', '11');

      expect(Passport.findAll).toHaveBeenCalledTimes(2);
      expect(save).not.toHaveBeenCalled();
    });

    it('writes nothing when the parent has no value for the linking key', async () => {
      expect.hasAssertions();
      const { Person, Passport, save } = setup({ personCode: null });

      await perform(Person, 'passport', '11');

      expect(Passport.findAll).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    });

    it('applies no condition beyond the link when the user has no scope', async () => {
      expect.hasAssertions();
      const { Person, Passport } = setup({ scope: null });

      await perform(Person, 'passport', '11');

      expect(Passport.findAll.mock.calls).toStrictEqual([
        [queried({ [Sequelize.Op.and]: [{ personCode: 'p-1' }, { id: { [Sequelize.Op.ne]: '11' } }] })],
        [queried({ id: '11' })],
      ]);
    });

    it('joins the relation a scope on a related field filters on', async () => {
      expect.hasAssertions();
      const { Person, Passport } = setup({
        scope: { field: 'owner:code', operator: 'equal', value: 'p-1' },
      });

      await perform(Person, 'passport', '11');

      expect(Passport.findAll.mock.calls.map(([{ include }]) => include.map(({ as }) => as)))
        .toStrictEqual([['owner'], ['owner']]);
    });

    it('keeps the association scope on the records it unlinks and links', async () => {
      expect.hasAssertions();
      const { Person, Picture, save } = setup();
      jest.spyOn(Picture, 'findAll')
        .mockResolvedValueOnce([Picture.build({ id: 20, ownerId: 1, ownerType: 'person' })])
        .mockResolvedValueOnce([Picture.build({ id: 21, ownerId: 1, ownerType: 'team' })]);

      await perform(Person, 'avatar', '21');

      expect(Picture.findAll.mock.calls[0]).toStrictEqual([queried({
        [Sequelize.Op.and]: [{ ownerId: 1, ownerType: 'person' }, { id: { [Sequelize.Op.ne]: '21' } }],
      })]);
      expect(save.mock.instances.map((picture) => [picture.id, picture.ownerId, picture.ownerType]))
        .toStrictEqual([[20, null, 'person'], [21, 1, 'person']]);
      expect(save.mock.calls[1]).toStrictEqual([]);
    });

    it('keeps the association setter when forest-express passes no scope context', async () => {
      expect.hasAssertions();
      const { Person, Passport, setter } = setup();
      const passport = Passport.build({ id: 11 });
      jest.spyOn(associationRecord, 'get').mockResolvedValue(passport);

      await perform(Person, 'passport', '11', null);

      expect(Passport.findAll).not.toHaveBeenCalled();
      expect(setter).toHaveBeenCalledWith(passport, { fields: null });
    });

    it('keeps the association setter on a belongs-to', async () => {
      expect.hasAssertions();
      const { Person, person } = setup();
      const setTeam = jest.spyOn(person, 'setTeam').mockResolvedValue();

      await perform(Person, 'team', '5');

      expect(setTeam).toHaveBeenCalledWith('5', { fields: null });
    });
  });
});
