import { fail } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { requireLogin } from "$lib/server/auth";
import { getActiveMembership } from "$lib/server/group-membership";
import { getFormatter } from "$lib/server/i18n";
import {
    computeCumulativeReimbursements,
    computeSmartReimbursements,
    createGiftTarget,
    deleteGiftTarget,
    ensureGiftTargetList,
    getFinanceListsForUser,
    getGiftTargets,
    getGroupMembers,
    getGroupWishlists,
    toMinorUnits,
    updateGiftTargetAmount
} from "$lib/server/finance";

export const load = (async () => {
    const user = requireLogin();
    const activeMembership = await getActiveMembership(user);

    // Make sure every gift target has its own finance list; this runs on every load so targets
    // created before a list existed are still covered.
    const preTargets = await getGiftTargets(activeMembership.groupId);
    for (const target of preTargets) {
        if (!target.listId) {
            await ensureGiftTargetList(target.id, user.id, activeMembership.groupId);
        }
    }

    const [lists, targets, groupMembers, groupWishlists] = await Promise.all([
        getFinanceListsForUser(user.id, activeMembership.groupId),
        getGiftTargets(activeMembership.groupId),
        getGroupMembers(activeMembership.groupId),
        getGroupWishlists(activeMembership.groupId)
    ]);

    // Each list is settled on its own and the payments are then combined, so a reimbursement is
    // always between two people who actually share the gift it refers to.
    const reimbursements = computeCumulativeReimbursements(lists);
    // The "smart" view nets every person's balance across all lists before simplifying the debts,
    // producing fewer payments at the cost of possibly pairing people who never shared a list.
    const smartReimbursements = computeSmartReimbursements(lists);

    // Map each finance list to its gift target so the table can show the budget status.
    const targetByListId = new Map(targets.filter((t) => t.listId).map((t) => [t.listId!, t]));

    return {
        lists,
        reimbursements,
        smartReimbursements,
        targets,
        targetByListId: [...targetByListId.entries()],
        groupMembers: groupMembers.map(({ id, name }) => ({ id, name })),
        groupWishlists: groupWishlists.map(({ id, name }) => ({ id, name })),
        defaultCurrency: lists[0]?.currency ?? "EUR"
    };
}) satisfies PageServerLoad;

export const actions: Actions = {
    addTarget: async ({ request }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const activeMembership = await getActiveMembership(user);

        const form = await request.formData();
        const rawMember = form.get("member");
        const rawName = form.get("name");
        const rawAmount = form.get("targetAmount");
        const currency = (form.get("currency") as string) || "EUR";

        const member = typeof rawMember === "string" ? rawMember.trim() : "";
        const name = typeof rawName === "string" ? rawName.trim() : "";

        let userId: string | null = null;
        let personName = name;

        if (member.startsWith("user:")) {
            userId = member.slice("user:".length);
            const groupMembers = await getGroupMembers(activeMembership.groupId);
            if (!groupMembers.some((m) => m.id === userId)) {
                return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
            }
            personName = groupMembers.find((m) => m.id === userId)?.name ?? "";
        } else if (member.startsWith("list:")) {
            const wishlistId = member.slice("list:".length);
            const wishlist = (await getGroupWishlists(activeMembership.groupId)).find(({ id }) => id === wishlistId);
            if (!wishlist) {
                return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
            }
            personName = wishlist.name;
        } else if (name === "") {
            return fail(400, { success: false, error: $t("errors.finance-member-name-required") });
        }

        const amount = Number(rawAmount);
        if (!Number.isFinite(amount) || amount < 0) {
            return fail(422, { success: false, error: $t("errors.invalid-price") });
        }

        await createGiftTarget(activeMembership.groupId, user.id, {
            userId,
            name: personName,
            targetAmount: toMinorUnits(amount, currency),
            currency
        });

        return { success: true };
    },

    updateTarget: async ({ request }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const activeMembership = await getActiveMembership(user);

        const form = await request.formData();
        const id = form.get("id");
        const rawAmount = form.get("targetAmount");
        const currency = (form.get("currency") as string) || "EUR";

        if (typeof id !== "string" || id === "") {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }

        const amount = Number(rawAmount);
        if (!Number.isFinite(amount) || amount < 0) {
            return fail(422, { success: false, error: $t("errors.invalid-price") });
        }

        // Make sure the target belongs to the user's group.
        const target = await getGiftTargets(activeMembership.groupId);
        if (!target.some((t) => t.id === id)) {
            return fail(404, { success: false, error: $t("errors.finance-list-not-found") });
        }

        await updateGiftTargetAmount(id, toMinorUnits(amount, currency));
        return { success: true };
    },

    deleteTarget: async ({ request }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const activeMembership = await getActiveMembership(user);

        const form = await request.formData();
        const id = form.get("id");
        if (typeof id !== "string" || id === "") {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }

        const targets = await getGiftTargets(activeMembership.groupId);
        if (!targets.some((t) => t.id === id)) {
            return fail(404, { success: false, error: $t("errors.finance-list-not-found") });
        }

        await deleteGiftTarget(id);
        return { success: true };
    }
};
