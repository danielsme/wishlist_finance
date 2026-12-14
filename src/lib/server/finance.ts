import { error } from "@sveltejs/kit";
import { client } from "./prisma";
import { getFormatter } from "./i18n";

export interface FinanceMemberView {
    id: string;
    userId: string | null;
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
    fromKey: string;
    toKey: string;
    amount: number;
}

export interface FinanceSummary {
    total: number;
    percentageTotal: number;
    members: FinanceMemberView[];
    reimbursements: FinanceReimbursement[];
}

export interface FinanceListMemberSummary {
    key: string;
    userId: string | null;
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

export interface GroupWishlistView {
    id: string;
    name: string;
    ownerId: string;
    ownerName: string;
}

/**
 * Builds a stable identity for a finance member across lists. Registered members are keyed by their
 * user id, while non-registered people are keyed by their name so the same person aggregates even if
 * they appear in several lists.
 */
export const financePersonKey = (userId: string | null, name: string) => (userId ? `user:${userId}` : `person:${name}`);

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
 * Returns the named wishlists of a group. Each wishlist represents a person (its owner) and can be
 * used either as a non-registered participant or as the source of imported expenses.
 */
export const getGroupWishlists = async (groupId: string): Promise<GroupWishlistView[]> => {
    const lists = await client.list.findMany({
        where: { groupId, name: { not: null } },
        select: { id: true, name: true, ownerId: true, owner: { select: { name: true } } }
    });
    return lists
        .map((list) => ({
            id: list.id,
            name: list.name ?? "",
            ownerId: list.ownerId,
            ownerName: list.owner.name
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
};

/**
 * Auto-imports the wishlist items that were claimed or marked as purchased in the wishlist selected
 * as the import source of a finance list. When no wishlist is selected nothing is imported. Every
 * imported expense keeps a reference to the original item (link and original price) while the
 * effective price stays editable.
 */
export const importFinanceItemsFromClaims = async (listId: string) => {
    const list = await client.financeList.findUnique({
        where: { id: listId },
        select: { id: true, importListId: true }
    });
    if (!list || !list.importListId) return;

    const claims = await client.itemClaim.findMany({
        where: {
            claimedById: { not: null },
            quantity: { gt: 0 },
            listId: list.importListId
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
    // and hands the user's manual quantity/price edits. The database also enforces a unique
    // (listId, claimId) constraint, so an already imported claim must be skipped as well: editing the
    // payer of an imported expense changes its (itemId, paidById) key while keeping the claimId,
    // which would otherwise make the import reinsert the same claim and crash the page.
    const existing = await client.financeItem.findMany({
        where: { listId, claimId: { not: null } },
        select: { itemId: true, paidById: true, claimId: true }
    });
    const existingKeys = new Set(existing.map((item) => `${item.itemId}:${item.paidById}`));
    const existingClaimIds = new Set(
        existing.map((item) => item.claimId).filter((claimId): claimId is string => claimId !== null)
    );

    const toCreate = [...expenses.values()].filter(
        (expense) =>
            !existingKeys.has(`${expense.itemId}:${expense.paidById}`) && !existingClaimIds.has(expense.claimId)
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
 * Sets the wishlist whose claimed/purchased items are imported into the finance list and rebuilds
 * the imported expenses. Passing `null` clears the selection and removes every imported expense.
 */
export const setFinanceImportList = async (listId: string, importListId: string | null) => {
    await client.financeItem.deleteMany({ where: { listId, claimId: { not: null } } });
    await client.financeList.update({ where: { id: listId }, data: { importListId } });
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
 * Reads the member percentages submitted as `percentage:<memberId>` form fields (used when editing
 * the percentages of an existing finance list).
 */
export const parseMemberPercentages = (form: FormData) => {
    const members: { memberId: string; percentage: number }[] = [];
    for (const [key, value] of form.entries()) {
        if (typeof value !== "string" || !key.startsWith("percentage:")) continue;
        const memberId = key.slice("percentage:".length);
        const percentage = value.trim() === "" ? 0 : Number(value);
        members.push({ memberId, percentage: Number.isFinite(percentage) ? percentage : 0 });
    }
    return members;
};

export interface NewFinanceMember {
    key: string;
    type: "user" | "list" | "name";
    value: string;
    percentage: number;
}

/**
 * Reads the participants selected while creating a finance list. Each participant is submitted as a
 * triple `memberType:<key>`, `memberValue:<key>` and `memberPercentage:<key>` where the type is
 * `user` (a registered group member), `list` (a wishlist representing a non-registered person) or
 * `name` (a free-typed person).
 */
export const parseNewFinanceMembers = (form: FormData): NewFinanceMember[] => {
    const entries = new Map<string, Partial<NewFinanceMember>>();
    const get = (key: string) => {
        let entry = entries.get(key);
        if (!entry) {
            entry = { key };
            entries.set(key, entry);
        }
        return entry;
    };

    for (const [field, raw] of form.entries()) {
        if (typeof raw !== "string") continue;
        const match = /^member(Type|Value|Percentage):(.+)$/.exec(field);
        if (!match) continue;
        const entry = get(match[2]);
        if (match[1] === "Type") {
            entry.type = raw as NewFinanceMember["type"];
        } else if (match[1] === "Value") {
            entry.value = raw;
        } else {
            const percentage = raw.trim() === "" ? 0 : Number(raw);
            entry.percentage = Number.isFinite(percentage) ? percentage : 0;
        }
    }

    return [...entries.values()]
        .filter((entry): entry is NewFinanceMember => Boolean(entry.type && entry.value))
        .map((entry) => ({ ...entry, percentage: entry.percentage ?? 0 }));
};

export const percentagesTotal = (members: { percentage: number }[]) =>
    Math.round(members.reduce((accum, member) => accum + member.percentage, 0) * 100) / 100;

/**
 * Recomputes the split percentages of a list so they add up to 100, distributing them evenly across
 * the current members. Adding or removing a member would otherwise leave the total different from
 * 100 and break the shares (allocateShares would no longer sum to the list total). The owner can
 * fine-tune the values afterwards from the percentages editor.
 */
export const redistributeMemberPercentages = async (listId: string) => {
    const members = await client.financeMember.findMany({
        where: { listId },
        select: { id: true },
        orderBy: { id: "asc" }
    });
    if (members.length === 0) return;

    const base = Math.floor((100 / members.length) * 100) / 100;
    const shares = members.map(() => base);
    shares[shares.length - 1] = Math.round((shares[shares.length - 1] + (100 - base * members.length)) * 100) / 100;

    await client.$transaction(
        members.map((member, index) =>
            client.financeMember.update({ where: { id: member.id }, data: { percentage: shares[index] } })
        )
    );
};

export const createFinanceList = async (
    ownerId: string,
    groupId: string,
    data: { name: string; currency: string },
    members: { userId: string | null; name: string | null; percentage: number }[]
) => {
    if (!members.some((member) => member.userId === ownerId)) {
        members = [...members, { userId: ownerId, name: null, percentage: members.length === 0 ? 100 : 0 }];
    }

    return client.financeList.create({
        data: {
            name: data.name,
            currency: data.currency,
            ownerId,
            groupId,
            members: {
                create: members.map((member) => ({
                    userId: member.userId,
                    name: member.name,
                    percentage: member.percentage
                }))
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
export const computeReimbursements = (members: { key: string; balance: number }[]): FinanceReimbursement[] => {
    const creditors = members
        .filter((m) => m.balance > 0)
        .map((m) => ({ key: m.key, amount: m.balance }))
        .toSorted((a, b) => b.amount - a.amount);
    const debtors = members
        .filter((m) => m.balance < 0)
        .map((m) => ({ key: m.key, amount: -m.balance }))
        .toSorted((a, b) => b.amount - a.amount);

    const reimbursements: FinanceReimbursement[] = [];
    let i = 0;
    let j = 0;
    while (i < creditors.length && j < debtors.length) {
        const amount = Math.min(creditors[i].amount, debtors[j].amount);
        if (amount > 0) {
            reimbursements.push({ fromKey: debtors[j].key, toKey: creditors[i].key, amount });
        }
        creditors[i].amount -= amount;
        debtors[j].amount -= amount;
        if (creditors[i].amount <= 0) i++;
        if (debtors[j].amount <= 0) j++;
    }
    return reimbursements;
};

/**
 * Settles several finance lists at once while keeping every payment inside the list it originates
 * from: each list is settled independently and the resulting debtor→creditor payments are
 * accumulated pairwise (cancelling opposite directions). Netted balances across lists are NOT used
 * because they can pair two people who never shared a list, producing a line where a user is not
 * part of that gift.
 */
export const computeCumulativeReimbursements = (
    lists: { members: { key: string; balance: number }[] }[]
): FinanceReimbursement[] => {
    const pairKey = (fromKey: string, toKey: string) => `${fromKey}\u0000${toKey}`;
    const pairs = new Map<string, FinanceReimbursement>();

    for (const list of lists) {
        for (const reimbursement of computeReimbursements(list.members)) {
            const key = pairKey(reimbursement.fromKey, reimbursement.toKey);
            const existing = pairs.get(key);
            if (existing) {
                existing.amount += reimbursement.amount;
            } else {
                pairs.set(key, { ...reimbursement });
            }
        }
    }

    // Cancel pairs pointing in both directions so a person never shows up as both payer and payee.
    const settled: FinanceReimbursement[] = [];
    const handled = new Set<string>();
    for (const [key, reimbursement] of pairs) {
        if (handled.has(key)) continue;
        const reverseKey = pairKey(reimbursement.toKey, reimbursement.fromKey);
        handled.add(key);
        handled.add(reverseKey);
        const reverse = pairs.get(reverseKey);
        const net = reimbursement.amount - (reverse?.amount ?? 0);
        if (net > 0) {
            settled.push({ fromKey: reimbursement.fromKey, toKey: reimbursement.toKey, amount: net });
        } else if (net < 0) {
            settled.push({ fromKey: reimbursement.toKey, toKey: reimbursement.fromKey, amount: -net });
        }
    }

    return settled.toSorted((a, b) => b.amount - a.amount);
};

/**
 * Simplifies the debts across all lists using each person's global net balance: A's positive and
 * negative balances are cancelled out before matching debtors to creditors. This produces fewer
 * payments (e.g. A→B and B→C collapse into A→C + B→C) but it can pair people who never shared a
 * list, so it is offered as an alternative view rather than the default.
 */
export const computeSmartReimbursements = (
    lists: { members: { key: string; balance: number }[] }[]
): FinanceReimbursement[] => {
    const balances = new Map<string, number>();
    for (const list of lists) {
        for (const member of list.members) {
            balances.set(member.key, (balances.get(member.key) ?? 0) + member.balance);
        }
    }
    return computeReimbursements([...balances.entries()].map(([key, balance]) => ({ key, balance }))).toSorted(
        (a, b) => b.amount - a.amount
    );
};

export const computeFinanceSummary = (
    members: {
        id: string;
        userId: string | null;
        name: string;
        username: string;
        picture: string | null;
        percentage: number;
    }[],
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
        const paid = member.userId ? (paidByUser.get(member.userId) ?? 0) : 0;
        return {
            id: member.id,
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
        reimbursements: computeReimbursements(
            memberViews.map((member) => ({ key: member.id, balance: member.balance }))
        )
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
                select: {
                    id: true,
                    userId: true,
                    name: true,
                    percentage: true,
                    user: { select: { name: true } }
                }
            },
            items: { select: { price: true, quantity: true, paidById: true, excluded: true } }
        }
    });

    return lists.map((list) => {
        // Reuse the detail-page math so the per-member balance matches the list view.
        const summary = computeFinanceSummary(
            list.members.map((member) => ({
                id: member.id,
                userId: member.userId,
                name: member.user?.name ?? member.name ?? "",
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
                key: financePersonKey(member.userId, member.name),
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
                }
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

/**
 * A gift target defines a person that must receive a gift and the budget allocated for it. It is
 * linked to a finance list that tracks the actual expenses for that gift.
 */
export interface GiftTargetView {
    id: string;
    userId: string | null;
    name: string;
    targetAmount: number;
    currency: string;
    listId: string | null;
    total: number;
    reached: boolean;
}

/**
 * Returns every gift target of a group with the total spent on the linked finance list and whether
 * the target budget has been reached.
 */
export const getGiftTargets = async (groupId: string): Promise<GiftTargetView[]> => {
    const targets = await client.giftTarget.findMany({
        where: { groupId },
        include: {
            user: { select: { name: true } },
            list: {
                include: { items: { select: { price: true, quantity: true, excluded: true } } }
            }
        }
    });

    return targets
        .map((target) => {
            const total = target.list
                ? target.list.items
                      .filter((item) => !item.excluded)
                      .reduce((accum, item) => accum + item.price * item.quantity, 0)
                : 0;
            return {
                id: target.id,
                userId: target.userId,
                name: target.user?.name ?? target.name ?? "",
                targetAmount: target.targetAmount,
                currency: target.currency,
                listId: target.listId,
                total,
                reached: target.targetAmount > 0 && total >= target.targetAmount
            } as GiftTargetView;
        })
        .toSorted((a, b) => a.name.localeCompare(b.name));
};

const normalizePersonName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * True when the group already has a finance list named after the person (full or partial match, so
 * "Elia" counts for "Isa-Elia"), meaning the recipient already owns a list for their gift.
 */
const hasListForPerson = async (groupId: string, personName: string): Promise<boolean> => {
    const person = normalizePersonName(personName);
    if (person.length < 3) return false;

    const lists = await client.financeList.findMany({ where: { groupId }, select: { name: true } });

    return lists.some((list) => {
        const name = normalizePersonName(list.name);
        if (name === person) return true;
        return name.length >= 3 && (name.includes(person) || person.includes(name));
    });
};

/**
 * Creates a finance list for a gift target when none is linked yet and the recipient does not
 * already have a list of their own. The list is named after the recipient so it can be recognised
 * at a glance in the finance table.
 */
export const ensureGiftTargetList = async (targetId: string, ownerId: string, groupId: string): Promise<void> => {
    const target = await client.giftTarget.findUnique({
        where: { id: targetId },
        include: { user: { select: { name: true } } }
    });
    if (!target || target.listId) return;

    const personName = target.user?.name ?? target.name ?? "Regalo";

    // The recipient already has a list of their own, so no further list must be added to the table.
    if (await hasListForPerson(groupId, personName)) return;

    const list = await client.financeList.create({
        data: {
            name: `Regalo per ${personName}`,
            currency: target.currency,
            ownerId,
            groupId,
            members: {
                create: [{ userId: ownerId, percentage: 100 }]
            }
        }
    });

    await client.giftTarget.update({
        where: { id: targetId },
        data: { listId: list.id }
    });
};

export const createGiftTarget = async (
    groupId: string,
    ownerId: string,
    data: { userId: string | null; name: string; targetAmount: number; currency: string }
) => {
    const target = await client.giftTarget.create({
        data: {
            groupId,
            userId: data.userId,
            name: data.userId ? null : data.name,
            targetAmount: data.targetAmount,
            currency: data.currency
        }
    });
    await ensureGiftTargetList(target.id, ownerId, groupId);
    return target;
};

export const updateGiftTargetAmount = async (id: string, targetAmount: number) =>
    client.giftTarget.update({ where: { id }, data: { targetAmount } });

export const deleteGiftTarget = async (id: string) => {
    const target = await client.giftTarget.findUnique({ where: { id }, select: { listId: true } });
    await client.giftTarget.delete({ where: { id } });
    // The linked finance list was created specifically for this target, so remove it as well.
    if (target?.listId) {
        await client.financeList.delete({ where: { id: target.listId } });
    }
};
