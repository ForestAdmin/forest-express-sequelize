const makeParseFilter = require('../../src/public/parse-filter');

describe('parseFilter', () => {
  function setup() {
    const perform = jest.fn();

    const FakeFiltersParser = jest.fn(function FakeClass() {
      this.perform = perform;
    });

    return { FakeFiltersParser, perform };
  }

  it('should create the parser and call perform', async () => {
    expect.assertions(3);

    const { FakeFiltersParser, perform } = setup();

    const opts = { Sequelize: 'fake' };
    const parseFilter = makeParseFilter(FakeFiltersParser, { opts });
    perform.mockResolvedValue('parsed-filter');

    const filter = { operator: 'equal', value: 'hello', field: 'label' };
    const modelSchema = { label: {} };
    const timezone = 'Europe/Paris';
    const result = await parseFilter(filter, modelSchema, timezone);

    expect(result).toBe('parsed-filter');
    expect(FakeFiltersParser).toHaveBeenCalledWith(modelSchema, timezone, opts);
    expect(perform).toHaveBeenCalledWith(JSON.stringify(filter));
  });

  describe('connection given to the parser', () => {
    const first = { models: { users: {} } };
    const second = { models: { books: {} } };
    const usersOn = (dialect) => ({ models: { users: {} }, options: { dialect } });
    const mysql = usersOn('mysql');
    const otherMysql = usersOn('mysql');
    const postgres = usersOn('postgres');

    it.each([
      ['the one defining the model', { first, second }, 'books', second],
      ['the only one, for an unknown model', { first }, 'other', first],
      ['none, for an unknown model among several', { first, second }, 'other', undefined],
      ['the last one, for a model defined twice', { mysql, otherMysql }, 'users', otherMysql],
      ['none, for a model defined on two dialects', { postgres, mysql }, 'users', undefined],
    ])('should be %s', async (label, connections, name, connection) => {
      expect.assertions(2);

      const { FakeFiltersParser } = setup();
      const opts = { Sequelize: 'fake', connections };
      const parseFilter = makeParseFilter(FakeFiltersParser, { opts });

      await parseFilter({}, { name }, 'Europe/Paris');

      expect(FakeFiltersParser.mock.calls[0][2]).toStrictEqual({ ...opts, connection });
      expect(FakeFiltersParser.mock.calls[0][2].connection).toBe(connection);
    });
  });

  it('should throw an error when the liana is not initialized', () => {
    expect.assertions(1);

    const { FakeFiltersParser } = setup();

    const parseFilter = makeParseFilter(FakeFiltersParser, {});

    expect(() => parseFilter({}, {}, 'Europe/Paris'))
      .toThrow('Liana must be initialized before using parseFilter');
  });
});
