import type { Context } from '.keystone/types';
import { requireFreshCapability } from '../access';
import { publicError } from '../lib/publicError';

/**
 * Take a shopper account off the Customers list, or put it back. Nothing is deleted:
 * the account still signs in and shops, and its orders and payments stay as they are.
 */
export async function setGroceryCustomerHidden(_root: unknown, args: { userId: string; hidden: boolean }, context: Context) {
  const { storeId } = await requireFreshCapability(context, 'canManageUsers');
  const user = await (context.prisma as any).user.findFirst({
    where: { id: String(args.userId || ''), storeId, roleId: null, staffAccessEvents: { none: {} } },
    select: { id: true, name: true, customerListHiddenAt: true },
  });
  if (!user) throw publicError('Customer not found in this store.');
  const customerListHiddenAt = args.hidden ? user.customerListHiddenAt || new Date() : null;
  await (context.prisma as any).user.update({ where: { id: user.id }, data: { customerListHiddenAt } });
  return { success: true, customerId: user.id, name: user.name, hidden: Boolean(customerListHiddenAt) };
}
