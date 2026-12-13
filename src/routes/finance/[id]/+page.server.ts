import { fail, redirect } from "@sveltejs/kit";
import { z } from "zod";
import type { Actions, PageServerLoad } from "./$types";
import { requireLogin } from "$lib/server/auth";
import { client } from "$lib/server/prisma";
import { getFormatter } from "$lib/server/i18n";
import { financeItemCreateSchema } from "$lib/server/validations";
import {
    computeFinanceSummary,
    getFinanceListForUser,
    getGroupMembers,
    getGroupWishlists,
    importFinanceItemsFromClaims,
    parseMemberPercentages,
    percentagesTotal,
    redistributeMemberPercentages,
    setFinanceImportList,
    toMinorUnits,
    verifyUserCanManageFinanceList
} from "$lib/server/finance";
import { resolve } from "$app/paths";

export const load = (async ({ params }) => {
    const user = requireLogin();

    // Import the items claimed or marked as purchased in the selected wishlist.
    await importFinanceItemsFromClaims(params.id);

    const list = await getFinanceListForUser(params.id, user.id);
    const wishlists = await getGroupWishlists(list.groupId);
    const groupMembers = await getGroupMembers(list.groupId);

    const members = list.members.map((member) => ({
        id: member.id,
        userId: member.userId,
        name: member.user?.name ?? member.name ?? "",
        username: member.user?.username ?? "",
        picture: member.user?.picture ?? null,
        percentage: member.percentage
    }));

    const summary = computeFinanceSummary(
        members,
        list.items.map((item) => ({
            price: item.price,
            quantity: item.quantity,
            paidById: item.paidById,
            excluded: item.excluded
        }))
    );

    const items = list.items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        paidById: item.paidById,
        paidByName: item.paidBy.name,
        addedById: item.addedById,
        addedByName: item.addedBy.name,
        originalPrice: item.originalPrice,
        originalCurrency: item.originalCurrency,
        url: item.url,
        claimId: item.claimId,
        excluded: item.excluded
    }));

    return {
        list: {
            id: list.id,
            name: list.name,
            currency: list.currency,
            ownerId: list.ownerId,
            ownerName: list.owner.name
        },
        members,
        items,
        summary,
        wishlists,
        groupMembers,
        importListId: list.importListId,
        currentUserId: user.id,
        isOwner: list.ownerId === user.id
    };
}) satisfies PageServerLoad;

export const actions: Actions = {
    setImportList: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        const form = await request.formData();
        const raw = form.get("listId");
        const importListId = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;

        if (importListId) {
            const isGroupList = await client.list.findFirst({
                where: { id: importListId, groupId: list.groupId },
                select: { id: true }
            });
            if (!isGroupList) {
                return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
            }
        }

        await setFinanceImportList(list.id, importListId);
        return { success: true };
    },

    addItem: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        const form = await request.formData();
        const parsed = financeItemCreateSchema.safeParse({
            name: form.get("name"),
            price: form.get("price"),
            paidById: form.get("paidById")
        });
        if (parsed.error) {
            return fail(422, {
                success: false,
                formErrors: z.flattenError(parsed.error).fieldErrors
            });
        }

        if (!list.members.some((member) => member.userId === parsed.data.paidById)) {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }

        await client.financeItem.create({
            data: {
                listId: list.id,
                name: parsed.data.name,
                price: toMinorUnits(parsed.data.price, list.currency),
                quantity: 1,
                paidById: parsed.data.paidById,
                addedById: user.id
            }
        });

        return { success: true };
    },

    updateItems: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        const form = await request.formData();
        const itemsById = new Map(list.items.map((item) => [item.id, item]));
        const memberIds = new Set(list.members.map((member) => member.userId));
        const updates = new Map<string, { price?: number; quantity?: number; paidById?: string }>();
        const getUpdate = (id: string) => {
            let update = updates.get(id);
            if (!update) {
                update = {};
                updates.set(id, update);
            }
            return update;
        };

        for (const [key, value] of form.entries()) {
            if (typeof value !== "string") continue;
            if (key.startsWith("price:")) {
                const itemId = key.slice("price:".length);
                if (!itemsById.has(itemId)) {
                    return fail(400, { success: false, error: $t("errors.finance-item-not-in-list") });
                }
                const amount = value.trim() === "" ? 0 : Number(value);
                if (!Number.isFinite(amount) || amount < 0) {
                    return fail(422, { success: false, error: $t("errors.invalid-price") });
                }
                getUpdate(itemId).price = toMinorUnits(amount, list.currency);
            } else if (key.startsWith("quantity:")) {
                const itemId = key.slice("quantity:".length);
                if (!itemsById.has(itemId)) {
                    return fail(400, { success: false, error: $t("errors.finance-item-not-in-list") });
                }
                const quantity = Number(value);
                if (!Number.isInteger(quantity) || quantity < 1) {
                    return fail(422, { success: false, error: $t("errors.invalid-quantity") });
                }
                getUpdate(itemId).quantity = quantity;
            } else if (key.startsWith("paidBy:")) {
                const itemId = key.slice("paidBy:".length);
                if (!itemsById.has(itemId)) {
                    return fail(400, { success: false, error: $t("errors.finance-item-not-in-list") });
                }
                if (!memberIds.has(value)) {
                    return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
                }
                getUpdate(itemId).paidById = value;
            }
        }

        if (updates.size === 0) {
            return { success: true };
        }

        await client.$transaction(
            [...updates.entries()].map(([id, data]) => client.financeItem.update({ where: { id }, data }))
        );

        return { success: true };
    },

    toggleItemExcluded: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        const form = await request.formData();
        const itemId = form.get("itemId");
        if (typeof itemId !== "string") {
            return fail(400, { success: false, error: $t("errors.must-specify-an-item-to-delete") });
        }
        const item = list.items.find((i) => i.id === itemId);
        if (!item) {
            return fail(404, { success: false, error: $t("errors.item-not-found") });
        }

        await client.financeItem.update({ where: { id: itemId }, data: { excluded: !item.excluded } });
        return { success: true };
    },

    deleteItem: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        const form = await request.formData();
        const itemId = form.get("itemId");
        if (typeof itemId !== "string") {
            return fail(400, { success: false, error: $t("errors.must-specify-an-item-to-delete") });
        }

        const item = list.items.find((i) => i.id === itemId);
        if (!item) {
            return fail(404, { success: false, error: $t("errors.item-not-found") });
        }
        if (item.claimId) {
            return fail(400, { success: false, error: $t("errors.finance-imported-item-not-deletable") });
        }
        if (list.ownerId !== user.id && item.addedById !== user.id) {
            return fail(403, { success: false, error: $t("errors.not-authorized") });
        }

        await client.financeItem.delete({ where: { id: itemId } });
        return { success: true };
    },

    updatePercentages: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        if (list.ownerId !== user.id) {
            return fail(403, { success: false, error: $t("errors.not-authorized") });
        }

        const form = await request.formData();
        const members = parseMemberPercentages(form);
        const memberIds = new Set(list.members.map((member) => member.id));
        if (members.length !== memberIds.size || members.some((member) => !memberIds.has(member.memberId))) {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }
        if (Math.abs(percentagesTotal(members) - 100) > 0.001) {
            return fail(400, { success: false, error: $t("errors.finance-percentages-must-total-100") });
        }

        await client.$transaction(
            members.map((member) =>
                client.financeMember.update({
                    where: { id: member.memberId },
                    data: { percentage: member.percentage }
                })
            )
        );

        return { success: true };
    },

    addMember: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        if (list.ownerId !== user.id) {
            return fail(403, { success: false, error: $t("errors.not-authorized") });
        }

        const form = await request.formData();
        const rawName = form.get("name");
        const name = typeof rawName === "string" ? rawName.trim() : "";
        const rawMember = form.get("member");
        const member = typeof rawMember === "string" ? rawMember.trim() : "";

        // A name typed by hand takes precedence over the dropdown selection.
        if (name !== "") {
            if (list.members.some((existing) => existing.name === name)) {
                return fail(400, { success: false, error: $t("errors.finance-member-already-in-list") });
            }
            await client.financeMember.create({ data: { listId: list.id, name, percentage: 0 } });
            await redistributeMemberPercentages(list.id);
            return { success: true };
        }

        if (member.startsWith("user:")) {
            const userId = member.slice("user:".length);
            const groupMembers = await getGroupMembers(list.groupId);
            if (!groupMembers.some((groupMember) => groupMember.id === userId)) {
                return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
            }
            if (list.members.some((existing) => existing.userId === userId)) {
                return fail(400, { success: false, error: $t("errors.finance-member-already-in-list") });
            }
            await client.financeMember.create({ data: { listId: list.id, userId, percentage: 0 } });
            await redistributeMemberPercentages(list.id);
            return { success: true };
        }

        if (member.startsWith("list:")) {
            const wishlistId = member.slice("list:".length);
            const wishlists = await getGroupWishlists(list.groupId);
            const wishlist = wishlists.find((candidate) => candidate.id === wishlistId);
            if (!wishlist) {
                return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
            }
            if (list.members.some((existing) => existing.name === wishlist.name)) {
                return fail(400, { success: false, error: $t("errors.finance-member-already-in-list") });
            }
            await client.financeMember.create({ data: { listId: list.id, name: wishlist.name, percentage: 0 } });
            await redistributeMemberPercentages(list.id);
            return { success: true };
        }

        return fail(400, { success: false, error: $t("errors.finance-member-name-required") });
    },

    removeMember: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const list = await getFinanceListForUser(params.id, user.id);

        if (list.ownerId !== user.id) {
            return fail(403, { success: false, error: $t("errors.not-authorized") });
        }

        const form = await request.formData();
        const memberId = form.get("memberId");
        if (typeof memberId !== "string") {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }
        const member = list.members.find((candidate) => candidate.id === memberId);
        if (!member) {
            return fail(404, { success: false, error: $t("errors.finance-member-not-in-list") });
        }
        if (member.userId === list.ownerId) {
            return fail(400, { success: false, error: $t("errors.finance-owner-cannot-be-removed") });
        }
        // A registered member who paid an expense cannot be removed: the expense would keep pointing
        // to a payer that is no longer part of the list, breaking the balance reconciliation.
        if (member.userId) {
            const paidItem = await client.financeItem.findFirst({
                where: { listId: list.id, paidById: member.userId },
                select: { id: true }
            });
            if (paidItem) {
                return fail(400, { success: false, error: $t("errors.finance-payer-cannot-be-removed") });
            }
        }

        await client.financeMember.delete({ where: { id: memberId } });
        await redistributeMemberPercentages(list.id);
        return { success: true };
    },

    rename: async ({ request, params }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        await verifyUserCanManageFinanceList(params.id, user.id);

        const form = await request.formData();
        const parsed = z
            .string()
            .trim()
            .min(1, $t("errors.name-must-not-be-blank"))
            .max(120)
            .safeParse(form.get("name"));
        if (parsed.error) {
            return fail(422, { success: false, error: z.flattenError(parsed.error).formErrors[0] });
        }

        await client.financeList.update({ where: { id: params.id }, data: { name: parsed.data } });
        return { success: true };
    },

    delete: async ({ params }) => {
        const user = requireLogin();
        await verifyUserCanManageFinanceList(params.id, user.id);
        await client.financeList.delete({ where: { id: params.id } });
        return redirect(302, resolve("/finance"));
    }
};
