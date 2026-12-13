import { fail, redirect } from "@sveltejs/kit";
import { z } from "zod";
import type { Actions, PageServerLoad } from "./$types";
import { requireLogin } from "$lib/server/auth";
import { getActiveMembership } from "$lib/server/group-membership";
import { getFormatter } from "$lib/server/i18n";
import { getFinanceListCreateSchema } from "$lib/server/validations";
import { createFinanceList, getGroupMembers, parseMemberPercentages, percentagesTotal, setFinanceImportUser } from "$lib/server/finance";
import { resolve } from "$app/paths";

export const load = (async () => {
    const user = requireLogin();
    const activeMembership = await getActiveMembership(user);
    const members = await getGroupMembers(activeMembership.groupId);

    return {
        currentUser: {
            id: user.id,
            name: user.name,
            username: user.username,
            picture: user.picture ?? null
        },
        members,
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

        const members = parseMemberPercentages(form);
        if (!members.some((member) => member.userId === user.id)) {
            members.push({ userId: user.id, percentage: 0 });
        }
        if (members.length === 0) {
            return fail(400, { success: false, error: $t("finance.select-at-least-one-member") });
        }
        if (Math.abs(percentagesTotal(members) - 100) > 0.001) {
            return fail(400, { success: false, error: $t("errors.finance-percentages-must-total-100") });
        }

        const groupMembers = await getGroupMembers(activeMembership.groupId);
        const validIds = new Set(groupMembers.map((member) => member.id));
        if (members.some((member) => !validIds.has(member.userId))) {
            return fail(400, { success: false, error: $t("errors.finance-member-not-in-list") });
        }

        const rawImportUserId = form.get("importUserId");
        const importUserId =
            typeof rawImportUserId === "string" && rawImportUserId.trim() !== "" ? rawImportUserId.trim() : null;
        if (importUserId && !validIds.has(importUserId)) {
            return fail(400, { success: false, error: $t("errors.user-not-in-group") });
        }

        const list = await createFinanceList(user.id, activeMembership.groupId, parsed.data, members);
        if (importUserId) {
            await setFinanceImportUser(list.id, importUserId);
        }
        return redirect(302, resolve("/finance/[id]", { id: list.id }));
    }
};
