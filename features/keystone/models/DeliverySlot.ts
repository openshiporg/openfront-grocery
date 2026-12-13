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

export const DeliverySlot = list({
  db: {
    // Mirrors the unique index the database already holds (migration 20261108150000), so the schema and the database agree.
    extendPrismaSchema: (schema) => schema.replace(/\n}$/, '\n  @@unique([storeId, date, startTime, endTime], map: "DeliverySlot_store_window_key")\n}'),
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
          const duplicate = await context.prisma.deliverySlot.findFirst({ where: { storeId, date: new Date(resolvedData.date), startTime: resolvedData.startTime, endTime: resolvedData.endTime }, select: { id: true } });
          if (duplicate) addValidationError(`There is already a delivery slot for ${resolvedData.startTime}–${resolvedData.endTime} on that day.`);
        }
        if (resolvedData.capacity !== undefined && Number(resolvedData.capacity) < 1) addValidationError('A slot needs room for at least one order.');
      },
      delete: async ({ item, addValidationError }) => { if (Number(item.currentBookings || 0) > 0) addValidationError('Booked delivery slots cannot be deleted'); } },
  },
  ui: {
    listView: {
      initialColumns: ["date", "startTime", "endTime", "capacity", "currentBookings", "isActive"],
    },
  },
  fields: {
    store: relationship({
      ref: 'Store.deliverySlots',
      db: { extendPrismaSchema: requiredRelationshipPrisma },
      graphql: { isNonNull: { read: true, create: true } },
      access: { create: permissions.canManageDelivery, update: () => false },
    }),
    orders: relationship({ ref: 'Order.deliverySlot', many: true, access: { update: () => false } }),
    // Date of the delivery slot
    date: timestamp({
      access: { update: () => false },
      validation: { isRequired: true },
      isIndexed: true,
      label: "Date",
      ui: {
        description: "Date for this delivery time window",
      },
    }),
    // Start time of the delivery window
    startTime: text({
      access: { update: () => false },
      validation: { isRequired: true },
      label: "Start Time",
      ui: {
        description: "Start time for this delivery window (e.g., '09:00')",
      },
    }),
    // End time of the delivery window
    endTime: text({
      access: { update: () => false },
      validation: { isRequired: true },
      label: "End Time",
      ui: {
        description: "End time for this delivery window (e.g., '11:00')",
      },
    }),
    // Maximum number of deliveries for this slot
    capacity: integer({
      access: { update: () => false },
      validation: { isRequired: true, min: 1 },
      defaultValue: 10,
      label: "Capacity",
      ui: {
        description: "Maximum number of deliveries that can be scheduled for this slot",
      },
    }),
    // Current number of deliveries booked
    currentBookings: integer({
      access: { create: () => false, update: () => false },
      defaultValue: 0,
      validation: { min: 0 },
      label: "Current Bookings",
      ui: {
        description: "Current number of deliveries booked for this slot",
      },
    }),
    // Whether the slot is active and available for booking
    isActive: checkbox({
      access: { update: () => false },
      defaultValue: true,
      label: "Is Active",
      ui: {
        description: "Whether this delivery slot is active and available for booking",
      },
    }),
    // Delivery fee for this slot (e.g., premium for express slots)
    deliveryFee: integer({
      access: { update: () => false },
      defaultValue: 0,
      validation: { min: 0 },
      label: "Delivery Fee (cents)",
      ui: {
        description: "Delivery fee in cents for this time slot (0 for free delivery)",
      },
    }),
    ...trackingFields,
  },
});
