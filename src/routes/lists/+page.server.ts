import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { client } from "$lib/server/prisma";
import { getActiveMembership } from "$lib/server/group-membership";
import { getConfig } from "$lib/server/config";
import { decodeMultiValueFilter } from "$lib/server/sort-filter-util";
import { requireLogin } from "$lib/server/auth";
import { getHiddenItemIds } from "$lib/server/list";

export const load = (async ({ url }) => {
    const user = requireLogin();

    const activeMembership = await getActiveMembership(user);
    const config = await getConfig(activeMembership.groupId);
    if (config.listMode === "registry") {
        const list = await client.list.findFirst({
            select: {
                id: true
            },
            where: {
                ownerId: user.id,
                groupId: activeMembership.groupId
            }
        });
        if (list) {
            redirect(302, `/lists/${list.id}`);
        }
        return {
            myLists: [],
            otherLists: [],
            lists: []
        };
    }

    const listIdFilter = decodeMultiValueFilter(url.searchParams.get("lists"));

    const userListsQuery = client.list.findMany({
        where: {
            ownerId: user.id,
            groupId: activeMembership.groupId
        },
        orderBy: {
            name: "asc"
        },
        select: {
            id: true,
            name: true,
            icon: true,
            iconColor: true,
            hideOwner: true,
            notForMe: true,
            owner: {
                select: {
                    id: true,
                    name: true,
                    username: true,
                    picture: true
                }
            },
            managers: {
                select: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            username: true,
                            picture: true
                        }
                    }
                }
            },
            items: {
                select: {
                    addedById: true,
                    approved: true,
                    item: {
                        select: {
                            id: true,
                            createdById: true,
                            name: true,
                            imageUrl: true,
                            mostWanted: true,
                            price: true,
                            quantity: true,
                            itemPrice: {
                                select: {
                                    id: true,
                                    value: true,
                                    currency: true
                                }
                            },
                            claims: {
                                select: {
                                    id: true,
                                    claimedById: true,
                                    purchased: true,
                                    quantity: true
                                }
                            }
                        }
                    }
                }
            },
            _count: {
                select: {
                    items: {
                        where: {
                            approved: false
                        }
                    }
                }
            }
        }
    });

    const otherListsQuery = client.list.findMany({
        where: {
            ownerId: {
                not: user.id
            },
            groupId: activeMembership.groupId
        },
        orderBy: [
            {
                owner: {
                    name: "asc"
                }
            },
            {
                name: "asc"
            }
        ],
        select: {
            id: true,
            name: true,
            icon: true,
            iconColor: true,
            hideOwner: true,
            owner: {
                select: {
                    id: true,
                    name: true,
                    username: true,
                    picture: true
                }
            },
            managers: {
                select: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            username: true,
                            picture: true
                        }
                    }
                }
            },
            items: {
                select: {
                    id: true,
                    approved: true,
                    addedById: true,
                    item: {
                        select: {
                            id: true,
                            createdById: true,
                            name: true,
                            imageUrl: true,
                            mostWanted: true,
                            price: true,
                            quantity: true,
                            itemPrice: {
                                select: {
                                    id: true,
                                    value: true,
                                    currency: true
                                }
                            },
                            claims: {
                                select: {
                                    id: true,
                                    purchased: true,
                                    quantity: true
                                }
                            }
                        }
                    }
                }
            }
        }
    });

    const [myLists, otherLists] = await Promise.all([userListsQuery, otherListsQuery]);

    // Items hidden from the logged in user by their creator must not show up anywhere, the creator
    // keeps seeing their own items.
    const hiddenItemIds = await getHiddenItemIds(user.id);
    const isVisible = (item: { id: number; createdById: string }) =>
        item.createdById === user.id || !hiddenItemIds.has(item.id);

    const lists = [
        ...myLists.map((list) => ({ id: list.id, name: list.name || list.owner.name })),
        ...otherLists.map((list) => ({ id: list.id, name: list.name || list.owner.name }))
    ];

    return {
        myLists: myLists
            .filter((list) => listIdFilter.length === 0 || listIdFilter.includes(list.id))
            .map((list) => {
                const ownerAndManagerIds = new Set([list.owner.id, ...list.managers.map(({ user }) => user.id)]);
                const visibleItems = list.items
                    .filter(({ item }) => isVisible(item))
                    // In "surprise" mode the owner only sees items added by themselves or a manager,
                    // matching the list detail page.
                    .filter(
                        ({ addedById }) =>
                            !(config.suggestions.enable && config.suggestions.method === "surprise") ||
                            ownerAndManagerIds.has(addedById)
                    );
                // Mirror the detail page's `showClaimForOwner`: the owner sees every claim when the
                // config allows it or when the list was created for someone else (`notForMe`).
                // Otherwise only their own claims are reflected, so the surprise is preserved.
                const showClaimsToOwner = config.claims.showForOwner || list.notForMe;
                return {
                    id: list.id,
                    name: list.name,
                    icon: list.icon,
                    iconColor: list.iconColor,
                    hideOwner: list.hideOwner,
                    owner: list.owner,
                    managers: list.managers.map(({ user }) => user),
                    claimedCount: undefined,
                    itemCount: visibleItems.reduce((accum, { item }) => accum + (item.quantity || 1), 0),
                    unapprovedCount: list._count.items,
                    items: visibleItems.map(({ item }) => {
                        const claims = showClaimsToOwner
                            ? item.claims
                            : item.claims.filter((claim) => claim.claimedById === user.id);
                        return {
                            id: item.id,
                            name: item.name,
                            imageUrl: item.imageUrl,
                            mostWanted: item.mostWanted,
                            price: item.price,
                            itemPrice: item.itemPrice,
                            claimed: claims.length > 0,
                            purchased: claims.some((claim) => claim.purchased)
                        };
                    })
                };
            }),
        otherLists: otherLists
            .filter((list) => listIdFilter.length === 0 || listIdFilter.includes(list.id))
            .map((list) => {
                const ownerAndManagerIds = new Set([list.owner.id, ...list.managers.map(({ user }) => user.id)]);
                const isManager = list.owner.id !== user.id && ownerAndManagerIds.has(user.id);
                const approvalMode = config.suggestions.enable && config.suggestions.method === "approval";
                const surpriseMode = config.suggestions.enable && config.suggestions.method === "surprise";

                // Mirror the visibility rules the list detail page applies through `getItems`: only
                // owners and managers see items awaiting approval, and in "surprise" mode managers
                // only see items added by the owner or another manager.
                const visibleItems = list.items
                    .filter(({ item }) => isVisible(item))
                    .filter(({ approved }) => !approvalMode || isManager || approved)
                    .filter(({ addedById }) => !surpriseMode || !isManager || ownerAndManagerIds.has(addedById));
                const claimedCount = visibleItems
                    .filter((it) => it.approved)
                    .reduce((accum, { item }) => {
                        if (item.quantity === null) return accum;
                        const itemClaimed = item.claims.reduce((a, { quantity }) => a + quantity, 0);
                        return accum + Math.min(itemClaimed, item.quantity);
                    }, 0);
                const itemCount = visibleItems
                    .filter((it) => it.approved)
                    .reduce((accum, { item }) => accum + (item.quantity || 1), 0);
                const toTableItem = (li: { item: (typeof list.items)[number]["item"] }) => ({
                    id: li.item.id,
                    name: li.item.name,
                    imageUrl: li.item.imageUrl,
                    mostWanted: li.item.mostWanted,
                    price: li.item.price,
                    itemPrice: li.item.itemPrice,
                    claimed: li.item.claims.length > 0,
                    purchased: li.item.claims.some((claim) => claim.purchased)
                });
                const items = visibleItems.filter((li) => ownerAndManagerIds.has(li.addedById)).map(toTableItem);
                const suggestedItems = visibleItems
                    .filter((li) => !ownerAndManagerIds.has(li.addedById))
                    .map(toTableItem);
                return {
                    id: list.id,
                    name: list.name,
                    icon: list.icon,
                    iconColor: list.iconColor,
                    hideOwner: list.hideOwner,
                    owner: list.owner,
                    managers: list.managers.map(({ user }) => user),
                    claimedCount,
                    itemCount,
                    items,
                    suggestedItems
                };
            }),
        lists
    };
}) satisfies PageServerLoad;
