import { fail, redirect } from "@sveltejs/kit";
import { z } from "zod";
import type { Actions, PageServerLoad } from "./$types";
import { requireLogin } from "$lib/server/auth";
import { getActiveMembership } from "$lib/server/group-membership";
import { getFormatter } from "$lib/server/i18n";
import { getFinanceListCreateSchema } from "$lib/server/validations";
import {
    createFinanceList,
    getGroupMembers,
    getGroupWishlists,
    parseNewFinanceMembers,
    percentagesTotal,
    setFinanceImportList
} from "$lib/server/finance";
import { resolve } from "$app/paths";

export const load = (async () => {
    const user = requireLogin();
    const activeMembership = await getActiveMembership(user);
    const members = await getGroupMembers(activeMembership.groupId);
    const wishlists = await getGroupWishlists(activeMembership.groupId);

    return {
        currentUser: {
            id: user.id,
            name: user.name,
            username: user.username,
            picture: user.picture ?? null
        },
        members,
        wishlists,
        defaultCurrency: "EUR"
    };
}) satisfies PageServerLoad;

export const actions: Actions = {
    persist: async ({ request }) => {
        const user = requireLogin();
        const $t = await getFormatter();
        const activeMembership = await getActiveMembership(user);

        const form = await request.formData();
        const schema = await getFinanceListCreateSchema();
        const parsed = schema.safeParse({
            name: form.get("name"),
            currency: form.get("currency")
        });
        if (parsed.error) {
            return fail(422, {
                success: false,
                formErrors: z.flattenError(parsed.error).fieldErrors
            });
        }

        const validUserIds = new Set((await getGroupMembers(activeMembership.groupId)).map((member) => member.id));
        const wishlists = await getGroupWishlists(activeMembership.groupId);
        const wishlistsById = new Map(wishlists.map((wishlist) => [wishlist.id, wishlist]));

        const selections = parseNewFinanceMembers(form);
        if (!selections.some((selection) => selection.type === "user" && selection.value === user.id)) {
            selections.push({ key: user.id, type: "user", value: user.id, percentage: 0 });
        }
        if (selections.length === 0) {
            return fail(400, { success: false, error: $t("finance.select-at-least-one-member") });
        }
        if (Math.abs(percentagesTotal(selections) - 100) > 0.001) {
            return fail(400, { success: false, error: $t("errors.finance-percentages-must-total-100") });
        }

        const members: { userId: string | null; name: string | null; percentage: number }[] = [];
        for (const selection of selections) {
            if (selection.type === "user") {
                if (!validUserIds.has(selection.value)) {
                    return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
                }
                members.push({ userId: selection.value, name: null, percentage: selection.percentage });
            } else if (selection.type === "list") {
                const wishlist = wishlistsById.get(selection.value);
                if (!wishlist) {
                    return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
                }
                members.push({ userId: null, name: wishlist.name, percentage: selection.percentage });
            } else {
                const name = selection.value.trim();
                if (name === "") {
                    return fail(400, { success: false, error: $t("errors.finance-member-name-required") });
                }
                members.push({ userId: null, name, percentage: selection.percentage });
            }
        }

        const rawImportListId = form.get("importListId");
        const importListId =
            typeof rawImportListId === "string" && rawImportListId.trim() !== "" ? rawImportListId.trim() : null;
        if (importListId && !wishlistsById.has(importListId)) {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }

        const list = await createFinanceList(user.id, activeMembership.groupId, parsed.data, members);
        if (importListId) {
            await setFinanceImportList(list.id, importListId);
        }
        return redirect(302, resolve("/finance/[id]", { id: list.id }));
    }
};
