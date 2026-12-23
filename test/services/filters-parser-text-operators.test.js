import Sequelize from 'sequelize';
import FiltersParser from '../../src/services/filters-parser';

/* eslint-disable quotes */
describe('services > filters-parser > text operators', () => {
  const connect = (dialect) => new Sequelize({
    dialect, logging: false, ...(dialect === 'sqlite' && { dialectModule: {} }),
  });
  const render = async (connection, condition) => {
    const parser = new FiltersParser({ fields: [] }, 'Europe/Paris', { Sequelize, connection });
    const where = await parser.perform({ field: 'name', ...condition });
    return connection.getQueryInterface().queryGenerator.whereQuery(where);
  };

  it.each([
    ['postgres', 'contains', `WHERE "name" LIKE '%50!%!_a!!\\b[c%' ESCAPE '!'`],
    ['postgres', 'starts_with', `WHERE "name" LIKE '50!%!_a!!\\b[c%' ESCAPE '!'`],
    ['postgres', 'ends_with', `WHERE "name" LIKE '%50!%!_a!!\\b[c' ESCAPE '!'`],
    ['postgres', 'not_contains', `WHERE "name" NOT LIKE '%50!%!_a!!\\b[c%' ESCAPE '!'`],
    ['mysql', 'contains', "WHERE `name` LIKE '%50!%!_a!!\\\\b[c%' ESCAPE '!'"],
    ['mssql', 'contains', "WHERE [name] LIKE N'%50!%!_a!!\\b![c%' ESCAPE '!'"],
    ['sqlite', 'contains', "WHERE `name` LIKE '%50!%!_a!!\\b[c%' ESCAPE '!'"],
  ])('should match it literally on %s with %s', async (dialect, operator, expected) => {
    expect.assertions(1);
    expect(await render(connect(dialect), { operator, value: '50%_a!\\b[c' })).toBe(expected);
  });

  it('should escape an opening bracket alone on mssql', async () => {
    expect.assertions(1);
    expect(await render(connect('mssql'), { operator: 'contains', value: '[ab]' }))
      .toBe("WHERE [name] LIKE N'%![ab]%' ESCAPE '!'");
  });

  it('should escape quotes for the dialect of the connection', async () => {
    expect.assertions(1);
    expect(await render(connect('postgres'), { operator: 'contains', value: "a_'b" }))
      .toBe(`WHERE "name" LIKE '%a!_''b%' ESCAPE '!'`);
  });

  it('should keep a plain pattern when nothing needs escaping', async () => {
    expect.assertions(1);
    const parser = new FiltersParser({ fields: [] }, 'Europe/Paris', {
      Sequelize, connection: connect('postgres'),
    });
    expect(await parser.perform({ field: 'name', operator: 'contains', value: 'to!to[a]' }))
      .toStrictEqual({ name: { [Sequelize.Op.like]: '%to!to[a]%' } });
  });

  it('should refuse such a value when the connection is unknown', async () => {
    expect.assertions(1);
    const parser = new FiltersParser({ fields: [] }, 'Europe/Paris', { Sequelize });
    await expect(parser.perform({ field: 'name', operator: 'contains', value: 'a_b' }))
      .rejects.toThrow('Cannot find the connection of the filtered model');
  });
});
