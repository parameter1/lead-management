const Pagination = require('./pagination');
const TypeAhead = require('./type-ahead');
const paginationResolvers = require('./resolvers');
const plugins = require('./plugins');

/**
 * Pagination options that run the queries with the simple collation instead of the default
 * `en_US`. Use them when the criteria filters a string field by equality or `$in` (e.g.
 * `identities.entity`): the indexes use the simple collation, and under `en_US` the planner
 * can't bound them, so it scans the whole collection. Collation only changes how strings
 * compare, so it makes no difference to a sort on a number or an ObjectId (`fieldCount`, `_id`).
 */
const simpleCollationOptions = { sort: { collation: { locale: 'simple' } } };

module.exports = {
  Pagination,
  TypeAhead,
  paginationResolvers,
  plugins,
  simpleCollationOptions,
};
