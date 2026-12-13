import { list } from "@keystone-6/core";
import {
  integer,
  checkbox,
  timestamp,
  text,
  relationship,
} from "@keystone-6/core/fields";
import { trackingFields } from "./trackingFields";
import { requiredRelationshipPrisma } from './relationshipConfig';
import { isSignedIn, permissions } from "../access";
import { currentMembershipStoreId, storeScopedFilter } from '../lib/storeAccess';
import { slotWindowError } from '../lib/slotWindow';

export const PickupSlot = list({
  db: {
    // Mirrors the unique index the database already holds (migration 20261108150000), so the schema and the database agree.
    extendPrismaSchema: (schema) => schema.replace(/\n}$/, '\n  @@unique([storeId, date, startTime, endTime], map: "PickupSlot_store_window_key")\n}'),
  },
  access: {
    operation: {
      query: isSignedIn,
      create: permissions.canManageDelivery,
      update: permissions.canManageDelivery,
      delete: permissions.canManageDelivery,
    },
    filter: {
      query: storeScopedFilter,
      update: storeScopedFilter,
      delete: storeScopedFilter,
    },
  },
  hooks: {
    resolveInput: async ({ resolvedData, context }) => {
      if (!context.session?.itemId) return resolvedData;
      const storeId = await currentMembershipStoreId({ session: context.session, context });
      if (!storeId) throw new Error('An active store is required');
      return { ...resolvedData, store: { connect: { id: storeId } } };
    },
    validate: {
      create: async ({ resolvedData, context, addValidationError }) => {
        const windowError = slotWindowError(resolvedData.startTime, resolvedData.endTime);
        if (windowError) addValidationError(windowError);
        const storeId = resolvedData.store?.connect?.id;
        if (!windowError && storeId && resolvedData.date) {
          const duplicate = await context.prisma.pickupSlot.findFirst({ where: { storeId, date: new Date(resolvedData.date), startTime: resolvedData.startTime, endTime: resolvedData.endTime }, select: { id: true } });
          if (duplicate) addValidationError(`There is already a pickup slot for ${resolvedData.startTime}–${resolvedData.endTime} on that day.`);
        }
        if (resolvedData.maxOrders !== undefined && Number(resolvedData.maxOrders) < 1) addValidationError('A slot needs room for at least one order.');
      },
      delete: async ({ item, addValidationError }) => { if (Number(item.currentOrders || 0) > 0) addValidationError('Booked pickup slots cannot be deleted'); } },
  },
  ui: {
    listView: {
      initialColumns: ["date", "startTime", "endTime", "maxOrders", "currentOrders", "isAvailable"],
    },
  },
  fields: {
    store: relationship({
      ref: 'Store.pickupSlots',
      db: { extendPrismaSchema: requiredRelationshipPrisma },
      graphql: { isNonNull: { read: true, create: true } },
      access: { create: permissions.canManageDelivery, update: () => false },
    }),
    orders: relationship({ ref: 'Order.pickupSlot', many: true, access: { update: () => false } }),
    date: timestamp({
      access: { update: () => false },
      validation: { isRequired: true },
      label: "Date",
      ui: {
        description: "Date for this pickup slot",
      },
    }),
    startTime: text({
      access: { update: () => false },
      validation: { isRequired: true },
      label: "Start Time",
      ui: {
        description: "Start time for this slot (e.g., '09:00')",
      },
    }),
    endTime: text({
      access: { update: () => false },
      validation: { isRequired: true },
      label: "End Time",
      ui: {
        description: "End time for this slot (e.g., '10:00')",
      },
    }),
    maxOrders: integer({
      access: { update: () => false },
      validation: { isRequired: true },
      defaultValue: 10,
      label: "Max Orders",
      ui: {
        description: "Maximum number of orders that can be scheduled for this slot",
      },
    }),
    currentOrders: integer({
      access: { create: () => false, update: () => false },
      defaultValue: 0,
      label: "Current Orders",
      ui: {
        description: "Current number of orders scheduled for this slot",
      },
    }),
    isActive: checkbox({
      access: { update: () => false },
      defaultValue: true,
      label: 'Operationally active',
      ui: { description: 'Operator-owned slot state; capacity changes never reopen a closed slot' },
    }),
    isAvailable: checkbox({
      access: { update: () => false },
      defaultValue: true,
      label: "Has capacity",
      ui: {
        description: "Derived from operational state and remaining capacity",
      },
    }),
    ...trackingFields,
  },
});
