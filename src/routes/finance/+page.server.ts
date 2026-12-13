import type { PageServerLoad } from "./$types";
import { requireLogin } from "$lib/server/auth";
import { getActiveMembership } from "$lib/server/group-membership";
import { computeCumulativeReimbursements, getFinanceListsForUser } from "$lib/server/finance";

export const load = (async () => {
    const user = requireLogin();
    const activeMembership = await getActiveMembership(user);
    const lists = await getFinanceListsForUser(user.id, activeMembership.groupId);

    // Each list is settled on its own and the payments are then combined, so a reimbursement is
    // always between two people who actually share the gift it refers to.
    const reimbursements = computeCumulativeReimbursements(lists);

    return {
        lists,
        reimbursements
    };
}) satisfies PageServerLoad;
