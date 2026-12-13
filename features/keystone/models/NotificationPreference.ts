import { list } from "@keystone-6/core";
import {
  checkbox,
  json,
  relationship,
} from "@keystone-6/core/fields";
import { isCurrentAccount, isSignedIn } from "../access";
import { ownerScopedFilter } from '../lib/storeAccess';
import { trackingFields } from "./trackingFields";
import { requiredRelationshipPrisma } from './relationshipConfig';

export const NotificationPreference = list({
  db: {
    // Mirrors the unique index the database already holds (migration 20261108150000), so the schema and the database agree.
    extendPrismaSchema: (schema) => schema.replace(/\n}$/, '\n  @@unique([userId], map: "NotificationPreference_user_key")\n}'),
  },
  access: {
    operation: {
      query: isSignedIn,
      create: isCurrentAccount,
      update: isCurrentAccount,
      delete: isCurrentAccount,
    },
    filter: {
      query: ownerScopedFilter('user'),
      update: ownerScopedFilter('user'),
      delete: ownerScopedFilter('user'),
    },
  },
  hooks: {
    resolveInput: async ({ operation, resolvedData, context }) => {
      // The owner is fixed at creation; an edit never re-links the record.
      if (operation !== 'create') return resolvedData;
      if (!context.session?.itemId) throw new Error('An authenticated owner is required');
      return { ...resolvedData, user: { connect: { id: context.session.itemId } } };
    },
  },
  ui: {
    labelField: "user",
    listView: {
      initialColumns: ["user", "orderUpdates", "deliveryAlerts", "priceDrops", "backInStock", "weeklyDeals"],
    },
  },
  fields: {
    // User relationship
    user: relationship({
      access: { create: () => false, update: () => false },
      db: { extendPrismaSchema: requiredRelationshipPrisma },
      graphql: { isNonNull: { read: true, create: true } },
      ref: "User",
      label: "User",
      ui: {
        description: "The user these preferences belong to",
      },
    }),
    // Order updates notifications
    orderUpdates: checkbox({
      defaultValue: true,
      label: "Order Updates",
      ui: {
        description: "Receive notifications about order status changes",
      },
    }),
    // Delivery alerts
    deliveryAlerts: checkbox({
      defaultValue: true,
      label: "Delivery Alerts",
      ui: {
        description: "Receive notifications about delivery status and ETA",
      },
    }),
    // Price drop notifications
    priceDrops: checkbox({
      defaultValue: false,
      label: "Price Drops",
      ui: {
        description: "Receive notifications when favorited products go on sale",
      },
    }),
    // Back in stock notifications
    backInStock: checkbox({
      defaultValue: false,
      label: "Back in Stock",
      ui: {
        description: "Receive notifications when out-of-stock products become available",
      },
    }),
    // Weekly deals digest
    weeklyDeals: checkbox({
      defaultValue: false,
      label: "Weekly Deals",
      ui: {
        description: "Receive weekly digest of deals and promotions",
      },
    }),
    // Notification channels (JSON array: email/sms/push)
    channels: json({
      label: "Notification Channels",
      ui: {
        description: "JSON array of notification channels: ['email', 'sms', 'push']",
      },
      defaultValue: ["email"],
    }),
    ...trackingFields,
  },
});
