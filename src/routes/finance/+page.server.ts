import type { PageServerLoad } from "./$types";
import { requireLogin } from "$lib/server/auth";
import { getActiveMembership } from "$lib/server/group-membership";
import { computeReimbursements, getFinanceListsForUser } from "$lib/server/finance";

export const load = (async () => {
    const user = requireLogin();
    const activeMembership = await getActiveMembership(user);
    const lists = await getFinanceListsForUser(user.id, activeMembership.groupId);

    // Cumulative balance per person across every list, used to settle up overall.
    const balances = new Map<string, number>();
    for (const list of lists) {
        for (const member of list.members) {
            balances.set(member.userId, (balances.get(member.userId) ?? 0) + member.balance);
        }
    }

    const reimbursements = computeReimbursements(
        [...balances.entries()].map(([userId, balance]) => ({ userId, balance }))
    );

    return {
        lists,
        reimbursements
    };
}) satisfies PageServerLoad;
