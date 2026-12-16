const upsertCustomers = require('@lead-management/sync/commands/upsert-customers');
const {
  Pagination,
  TypeAhead,
  paginationResolvers,
  simpleCollationOptions,
} = require('../pagination');
const Identity = require('../../mongodb/models/identity');

const { isArray } = Array;

/**
 * The identity list's date and number sorts, each backed by a `{ field, _id }` index (`createdAt`
 * resolves to `_id`). Collation doesn't change how dates or numbers compare, and the default
 * `en_US` would keep the planner from using those (simple-collation) indexes, so every page of
 * the list sorted all 311k identities on indm. The profile-field sorts (strings) keep `en_US`.
 */
const SIMPLE_COLLATION_SORT_FIELDS = new Set([
  'omeda.ChangedDate',
  'omeda.SignUpDate',
  'lastRetrievedAt',
  'fieldCount',
  'createdAt',
]);

module.exports = {
  /**
   *
   */
  IdentityConnection: paginationResolvers.connection,

  /**
   *
   */
  Identity: {
    attributes: async ({ attributes }, _, { loaders }) => {
      if (!attributes) return {};
      const formatted = await Promise.all(Object.keys(attributes).filter((key) => {
        const attr = attributes[key];
        return attr && attr.entity && attr.value != null;
      }).map(async (key) => {
        const { entity, value } = attributes[key];
        const demo = await loaders.omedaDemographicEntity.load(entity);
        if (!demo) return null;
        const demoValues = demo.get('data.DemographicValues');
        if (!demoValues || !demoValues.length) return null;
        const demoValue = demoValues.find((v) => v.Id === value);
        return demoValue ? { key, label: demoValue.Description } : null;
      }));
      return formatted.filter((v) => v).reduce((o, { key, label }) => ({ ...o, [key]: label }), {});
    },
    createdAt: (identity) => identity.get('omeda.SignUpDate'),
    updatedAt: (identity) => identity.get('omeda.ChangedDate'),
    /**
     *
     */
    inactiveCustomers: ((identity, _, { loaders }) => {
      const { inactiveCustomerIds } = identity;
      if (!isArray(inactiveCustomerIds) || !inactiveCustomerIds.length) return [];
      return loaders.customer.loadMany(inactiveCustomerIds);
    }),

    /**
     *
     */
    inactiveCampaigns: ((identity, _, { loaders }) => {
      const { inactiveCampaignIds } = identity;
      if (!isArray(inactiveCampaignIds) || !inactiveCampaignIds.length) return [];
      return loaders.campaign.loadMany(inactiveCampaignIds);
    }),

    /**
     *
     */
    inactiveLineItems: ((identity, _, { loaders }) => {
      const { inactiveLineItemIds } = identity;
      if (!isArray(inactiveLineItemIds) || !inactiveLineItemIds.length) return [];
      return loaders.lineItem.loadMany(inactiveLineItemIds);
    }),
  },

  /**
   *
   */
  Query: {
    /**
     *
     */
    identity: async (root, { input }, { auth }) => {
      auth.check();
      const { id } = input;
      const record = await Identity.findById(id);
      if (!record) throw new Error(`No identity record found for ID ${id}.`);
      return record;
    },

    /**
     *
     */
    identityExport: async (_, { input }, { auth }) => {
      auth.check();
      const { emails } = input;
      return Identity.find({ emailAddress: { $in: emails } });
    },

    /**
     *
     */
    allIdentities: (root, { pagination, sort }, { auth }) => {
      auth.check();
      const options = sort && SIMPLE_COLLATION_SORT_FIELDS.has(sort.field)
        ? simpleCollationOptions
        : undefined;
      return new Pagination(Identity, { pagination, sort }, options);
    },

    /**
     *
     */
    searchIdentities: (root, { pagination, search, options }, { auth }) => {
      auth.check();
      const { field, phrase } = search;
      const instance = new TypeAhead(field, phrase, {}, options);
      return instance.paginate(Identity, pagination);
    },
  },

  /**
   *
   */
  Mutation: {
    /**
     *
     */
    identityActivation: async (root, { input }, { auth }) => {
      auth.check();
      const { identityId, active } = input;
      const identity = await Identity.findById(identityId);
      if (!identity) throw new Error(`No identity found for ID '${identityId}'`);
      identity.inactive = !active;
      return identity.save();
    },

    /**
     *
     */
    identityCustomerActivation: async (root, { input }, { auth }) => {
      auth.check();
      const { identityId, active, customerId } = input;
      const identity = await Identity.findById(identityId);
      if (!identity) throw new Error(`No identity found for ID '${identityId}'`);
      if (!active) {
        identity.inactiveCustomerIds.push(customerId);
      } else {
        const inactiveCustomerIds = identity.inactiveCustomerIds.filter((cid) => `${cid}` !== `${customerId}`);
        identity.inactiveCustomerIds = inactiveCustomerIds;
      }
      return identity.save();
    },

    /**
     *
     */
    identityCampaignActivation: async (root, { input }, { auth }) => {
      auth.check();
      const { identityId, active, campaignId } = input;
      const identity = await Identity.findById(identityId);
      if (!identity) throw new Error(`No identity found for ID '${identityId}'`);
      if (!active) {
        identity.inactiveCampaignIds.push(campaignId);
      } else {
        const inactiveCampaignIds = identity.inactiveCampaignIds.filter((cid) => `${cid}` !== `${campaignId}`);
        identity.inactiveCampaignIds = inactiveCampaignIds;
      }
      return identity.save();
    },

    /**
     *
     */
    identityLineItemActivation: async (root, { input }, { auth }) => {
      auth.check();
      const { identityId, active, lineItemId } = input;
      const identity = await Identity.findById(identityId);
      if (!identity) throw new Error(`No identity found for ID '${identityId}'`);

      let inactiveLineItemIds = isArray(identity.inactiveLineItemIds)
        ? identity.inactiveLineItemIds : [];

      if (!active) {
        inactiveLineItemIds.push(lineItemId);
      } else {
        const filtered = inactiveLineItemIds.filter((cid) => `${cid}` !== `${lineItemId}`);
        inactiveLineItemIds = filtered;
      }
      identity.inactiveLineItemIds = inactiveLineItemIds;
      return identity.save();
    },

    /**
     *
     */
    refreshIdentity: async (_, { input }, { auth, tenant }) => {
      auth.check();
      const { id } = input;
      const record = await Identity.findById(id);
      if (!record) throw new Error(`No identity found for ID ${id}.`);
      await upsertCustomers({ tenantKey: tenant.key, encryptedCustomerIds: [record.get('omeda.EncryptedCustomerId')] });
      return Identity.findById(id);
    },
  },
};
