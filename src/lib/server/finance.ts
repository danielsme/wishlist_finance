import { error } from "@sveltejs/kit";
import { client } from "./prisma";
import { getFormatter } from "./i18n";

export interface FinanceMemberView {
    userId: string;
    name: string;
    username: string;
    picture: string | null;
    percentage: number;
    share: number;
    paid: number;
    balance: number;
}

export interface FinanceItemView {
    id: string;
    name: string;
    price: number;
    quantity: number;
    paidById: string;
    addedById: string;
    createdAt: Date;
    originalPrice: number | null;
    originalCurrency: string | null;
    url: string | null;
    itemId: number | null;
    claimId: string | null;
    excluded: boolean;
}

export interface FinanceReimbursement {
    fromUserId: string;
    toUserId: string;
    amount: number;
}

export interface FinanceSummary {
    total: number;
    percentageTotal: number;
    members: FinanceMemberView[];
    reimbursements: FinanceReimbursement[];
}

export interface FinanceListMemberSummary {
    userId: string;
    name: string;
    percentage: number;
    balance: number;
}

export interface FinanceListSummary {
    id: string;
    name: string;
    currency: string;
    ownerId: string;
    groupId: string;
    memberCount: number;
    itemCount: number;
    total: number;
    isOwner: boolean;
    members: FinanceListMemberSummary[];
}

export interface GroupMemberView {
    id: string;
    name: string;
    username: string;
    picture: string | null;
}

/**
 * Returns the members of a group, sorted by name. Used to pick the participants of a finance list.
 */
export const getGroupMembers = async (groupId: string): Promise<GroupMemberView[]> => {
    const memberships = await client.userGroupMembership.findMany({
        where: { groupId },
        select: {
            user: { select: { id: true, name: true, username: true, picture: true } }
        }
    });
    return memberships.map((membership) => membership.user).toSorted((a, b) => a.name.localeCompare(b.name));
};

/**
 * Auto-imports the wishlist items that the selected user of a finance list claimed or marked as
 * purchased. When no user is selected nothing is imported. Every imported expense keeps a reference
 * to the original item (link and original price) while the effective price stays editable.
 */
export const importFinanceItemsFromClaims = async (listId: string) => {
    const list = await client.financeList.findUnique({
        where: { id: listId },
        select: { id: true, groupId: true, importUserId: true }
    });
    if (!list || !list.importUserId) return;

    const claims = await client.itemClaim.findMany({
        where: {
            claimedById: { not: null },
            quantity: { gt: 0 },
            item: { userId: list.importUserId },
            list: { groupId: list.groupId }
        },
        include: {
            item: { include: { itemPrice: true } }
        }
    });

    // A single product can be claimed in several chunks by the same user (e.g. claim 1 then 2 more):
    // those claims must collapse into one expense with the combined quantity, otherwise the product
    // shows up multiple times with partial quantities.
    const expenses = new Map<
        string,
        {
            itemId: number;
            claimId: string;
            name: string;
            price: number;
            originalPrice: number | null;
            originalCurrency: string | null;
            url: string | null;
            quantity: number;
            paidById: string;
        }
    >();

    for (const claim of claims) {
        if (!claim.claimedById) continue;
        const key = `${claim.itemId}:${claim.claimedById}`;
        const existing = expenses.get(key);
        if (existing) {
            existing.quantity += claim.quantity;
            continue;
        }
        expenses.set(key, {
            itemId: claim.itemId,
            claimId: claim.id,
            name: claim.item.name,
            price: claim.item.itemPrice?.value ?? 0,
            originalPrice: claim.item.itemPrice?.value ?? null,
            originalCurrency: claim.item.itemPrice?.currency ?? null,
            url: claim.item.url,
            quantity: claim.quantity,
            paidById: claim.claimedById
        });
    }

    // Deduplicate by product + payer so re-opening the page never duplicates an imported expense
    // and hands the user's manual quantity/price edits.
    const existing = await client.financeItem.findMany({
        where: { listId, claimId: { not: null } },
        select: { itemId: true, paidById: true }
    });
    const existingKeys = new Set(existing.map((item) => `${item.itemId}:${item.paidById}`));

    const toCreate = [...expenses.values()].filter(
        (expense) => !existingKeys.has(`${expense.itemId}:${expense.paidById}`)
    );
    if (toCreate.length === 0) return;

    await client.financeItem.createMany({
        data: toCreate.map((expense) => ({
            listId,
            name: expense.name,
            price: expense.price,
            originalPrice: expense.originalPrice,
            originalCurrency: expense.originalCurrency,
            url: expense.url,
            itemId: expense.itemId,
            claimId: expense.claimId,
            quantity: expense.quantity,
            paidById: expense.paidById,
            addedById: expense.paidById
        }))
    });
};

/**
 * Sets the user whose wishlist is imported into the finance list and rebuilds the imported expenses.
 * Passing `null` clears the selection and removes every imported expense.
 */
export const setFinanceImportUser = async (listId: string, importUserId: string | null) => {
    await client.financeItem.deleteMany({ where: { listId, claimId: { not: null } } });
    await client.financeList.update({ where: { id: listId }, data: { importUserId } });
    await importFinanceItemsFromClaims(listId);
};

const getMaxFractionDigits = (currency: string) => {
    try {
        return (
            new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2
        );
    } catch {
        return 2;
    }
};

/**
 * Converts a decimal amount (e.g. 12.5) into the currency's minor unit (e.g. 1250 cents).
 */
export const toMinorUnits = (value: number, currency: string) =>
    Math.round(value * Math.pow(10, getMaxFractionDigits(currency)));

/**
 * Reads the member percentages submitted as `percentage:<userId>` form fields.
 */
export const parseMemberPercentages = (form: FormData) => {
    const members: { userId: string; percentage: number }[] = [];
    for (const [key, value] of form.entries()) {
        if (typeof value !== "string" || !key.startsWith("percentage:")) continue;
        const userId = key.slice("percentage:".length);
        const percentage = value.trim() === "" ? 0 : Number(value);
        members.push({ userId, percentage: Number.isFinite(percentage) ? percentage : 0 });
    }
    return members;
};

export const percentagesTotal = (members: { percentage: number }[]) =>
    Math.round(members.reduce((accum, member) => accum + member.percentage, 0) * 100) / 100;

export const createFinanceList = async (
    ownerId: string,
    groupId: string,
    data: { name: string; currency: string },
    members: { userId: string; percentage: number }[]
) => {
    const memberIds = new Set(members.map((m) => m.userId));
    if (!memberIds.has(ownerId)) {
        members = [...members, { userId: ownerId, percentage: members.length === 0 ? 100 : 0 }];
    }

    return client.financeList.create({
        data: {
            name: data.name,
            currency: data.currency,
            ownerId,
            groupId,
            members: {
                create: members.map((m) => ({ userId: m.userId, percentage: m.percentage }))
            }
        }
    });
};

/**
 * Allocates the total across members proportionally to their percentage.
 * Uses the largest remainder method so the integer shares always sum to the total.
 */
const allocateShares = (total: number, percentages: number[]): number[] => {
    const rawShares = percentages.map((p) => (total * p) / 100);
    const shares = rawShares.map((s) => Math.floor(s));
    let remainder = total - shares.reduce((accum, s) => accum + s, 0);

    const byFraction = rawShares
        .map((s, idx) => ({ idx, fraction: s - Math.floor(s) }))
        .toSorted((a, b) => b.fraction - a.fraction);

    for (let k = 0; k < byFraction.length && remainder > 0; k++) {
        shares[byFraction[k].idx] += 1;
        remainder -= 1;
    }

    return shares;
};

/**
 * Greedy debt simplification: matches the largest debtor with the largest creditor.
 */
export const computeReimbursements = (
    members: { userId: string; balance: number }[]
): FinanceReimbursement[] => {
    const creditors = members
        .filter((m) => m.balance > 0)
        .map((m) => ({ userId: m.userId, amount: m.balance }))
        .toSorted((a, b) => b.amount - a.amount);
    const debtors = members
        .filter((m) => m.balance < 0)
        .map((m) => ({ userId: m.userId, amount: -m.balance }))
        .toSorted((a, b) => b.amount - a.amount);

    const reimbursements: FinanceReimbursement[] = [];
    let i = 0;
    let j = 0;
    while (i < creditors.length && j < debtors.length) {
        const amount = Math.min(creditors[i].amount, debtors[j].amount);
        if (amount > 0) {
            reimbursements.push({ fromUserId: debtors[j].userId, toUserId: creditors[i].userId, amount });
        }
        creditors[i].amount -= amount;
        debtors[j].amount -= amount;
        if (creditors[i].amount <= 0) i++;
        if (debtors[j].amount <= 0) j++;
    }
    return reimbursements;
};

export const computeFinanceSummary = (
    members: { userId: string; name: string; username: string; picture: string | null; percentage: number }[],
    items: { price: number; quantity: number; paidById: string; excluded?: boolean }[]
): FinanceSummary => {
    const included = items.filter((item) => !item.excluded);
    const total = included.reduce((accum, item) => accum + item.price * item.quantity, 0);
    const shares = allocateShares(
        total,
        members.map((m) => m.percentage)
    );

    const paidByUser = new Map<string, number>();
    for (const item of included) {
        paidByUser.set(item.paidById, (paidByUser.get(item.paidById) ?? 0) + item.price * item.quantity);
    }

    const memberViews: FinanceMemberView[] = members.map((member, idx) => {
        const paid = paidByUser.get(member.userId) ?? 0;
        return {
            userId: member.userId,
            name: member.name,
            username: member.username,
            picture: member.picture,
            percentage: member.percentage,
            share: shares[idx],
            paid,
            balance: paid - shares[idx]
        };
    });

    return {
        total,
        percentageTotal: members.reduce((accum, m) => accum + m.percentage, 0),
        members: memberViews,
        reimbursements: computeReimbursements(memberViews)
    };
};

export const getFinanceListsForUser = async (userId: string, groupId: string): Promise<FinanceListSummary[]> => {
    const lists = await client.financeList.findMany({
        where: {
            groupId,
            OR: [{ ownerId: userId }, { members: { some: { userId } } }]
        },
        orderBy: { createdAt: "desc" },
        include: {
            members: {
                select: { userId: true, percentage: true, user: { select: { name: true } } }
            },
            items: { select: { price: true, quantity: true, paidById: true, excluded: true } }
        }
    });

    return lists.map((list) => {
        // Reuse the detail-page math so the per-member balance matches the list view.
        const summary = computeFinanceSummary(
            list.members.map((member) => ({
                userId: member.userId,
                name: member.user.name,
                username: "",
                picture: null,
                percentage: member.percentage
            })),
            list.items
        );

        return {
            id: list.id,
            name: list.name,
            currency: list.currency,
            ownerId: list.ownerId,
            groupId: list.groupId,
            memberCount: list.members.length,
            itemCount: list.items.length,
            total: summary.total,
            isOwner: list.ownerId === userId,
            members: summary.members.map((member) => ({
                userId: member.userId,
                name: member.name,
                percentage: member.percentage,
                balance: member.balance
            }))
        };
    });
};

export const getFinanceListForUser = async (listId: string, userId: string) => {
    const $t = await getFormatter();

    const list = await client.financeList.findUnique({
        where: { id: listId },
        include: {
            owner: { select: { id: true, name: true } },
            members: {
                include: {
                    user: { select: { id: true, name: true, username: true, picture: true } }
                },
                orderBy: { user: { name: "asc" } }
            },
            items: {
                include: {
                    paidBy: { select: { id: true, name: true } },
                    addedBy: { select: { id: true, name: true } }
                },
                orderBy: { createdAt: "asc" }
            }
        }
    });

    if (!list) {
        error(404, $t("errors.finance-list-not-found"));
    }

    const isMember = list.members.some((m) => m.userId === userId);
    if (list.ownerId !== userId && !isMember) {
        error(403, $t("errors.not-authorized"));
    }

    return list;
};

export const verifyUserCanManageFinanceList = async (listId: string, userId: string) => {
    const $t = await getFormatter();

    const list = await client.financeList.findUnique({
        where: { id: listId },
        select: { ownerId: true }
    });

    if (!list) {
        error(404, $t("errors.finance-list-not-found"));
    }
    if (list.ownerId !== userId) {
        error(403, $t("errors.not-authorized"));
    }

    return list;
};
