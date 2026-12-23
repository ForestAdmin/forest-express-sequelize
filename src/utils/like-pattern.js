import Database from './database';

const ESCAPE_CHARACTER = '!';

/**
 * The right-hand side of a LIKE matching `value` literally.
 *
 * A value with nothing to escape stays a plain string: the `filter` of a smart field receives it.
 * The others name their escape character, as mssql and sqlite have none by default. A backslash is
 * among them, being the default one of postgres and mysql.
 * @param {import('sequelize').Sequelize} connection gives the dialect and its string escaping
 * @param {*} value
 * @param {{ prefix?: string, suffix?: string }} wildcards what surrounds the value
 */
exports.literalLikePattern = (connection, value, { prefix = '', suffix = '' }) => {
  const text = `${value}`;
  if (!/[%_\\[]/.test(text)) return `${prefix}${text}${suffix}`;

  if (!connection) throw new Error('Cannot find the connection of the filtered model');

  const isMSSQL = Database.isMSSQL(connection);
  if (!isMSSQL && !/[%_\\]/.test(text)) return `${prefix}${text}${suffix}`;

  const escaped = text.replace(isMSSQL ? /[!%_[]/g : /[!%_]/g, `${ESCAPE_CHARACTER}$&`);
  return connection.literal(
    `${connection.escape(`${prefix}${escaped}${suffix}`)} ESCAPE '${ESCAPE_CHARACTER}'`,
  );
};
