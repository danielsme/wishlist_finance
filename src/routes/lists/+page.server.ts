import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { client } from "$lib/server/prisma";
import { getActiveMembership } from "$lib/server/group-membership";
import { getConfig } from "$lib/server/config";
import { decodeMultiValueFilter } from "$lib/server/sort-filter-util";
import { requireLogin } from "$lib/server/auth";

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
            users: [
                {
                    id: user.id,
                    name: user.name,
                    picture: user.picture || null
                }
            ]
        };
    }

    const userIdFilter = decodeMultiValueFilter(url.searchParams.get("users"));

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
                    approved: true,
                    item: {
                        select: {
                            id: true,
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
                },
                where: {
                    addedBy:
                        config.suggestions.enable && config.suggestions.method === "surprise"
                            ? { username: user.username }
                            : undefined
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

    const users = [
        {
            id: user.id,
            name: user.name,
            picture: user.picture || null
        },
        ...new Set(
            otherLists.map((list) => ({
                id: list.owner.id,
                name: list.owner.name,
                picture: list.owner.picture || null
            }))
        )
    ];

    return {
        myLists: myLists
            .filter((list) => userIdFilter.length === 0 || userIdFilter.includes(list.owner.id))
            .map((list) => {
                return {
                    id: list.id,
                    name: list.name,
                    icon: list.icon,
                    iconColor: list.iconColor,
                    hideOwner: list.hideOwner,
                    owner: list.owner,
                    managers: list.managers.map(({ user }) => user),
                    claimedCount: undefined,
                    itemCount: list.items.reduce((accum, { item }) => accum + (item.quantity || 1), 0),
                    unapprovedCount: list._count.items,
                    items: list.items.map(({ item }) => ({
                        id: item.id,
                        name: item.name,
                        imageUrl: item.imageUrl,
                        mostWanted: item.mostWanted,
                        price: item.price,
                        itemPrice: item.itemPrice,
                        claimed: item.claims.length > 0,
                        purchased: item.claims.some((claim) => claim.purchased)
                    }))
                };
            }),
        otherLists: otherLists
            .filter((list) => userIdFilter.length === 0 || userIdFilter.includes(list.owner.id))
            .map((list) => {
                const claimedCount = list.items
                    .filter((it) => it.approved)
                    .reduce((accum, { item }) => {
                        if (item.quantity === null) return accum;
                        const itemClaimed = item.claims.reduce((a, { quantity }) => a + quantity, 0);
                        return accum + Math.min(itemClaimed, item.quantity);
                    }, 0);
                const itemCount = list.items
                    .filter((it) => it.approved)
                    .reduce((accum, { item }) => accum + (item.quantity || 1), 0);
                const ownerAndManagerIds = new Set([list.owner.id, ...list.managers.map(({ user }) => user.id)]);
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
                const items = list.items.filter((li) => ownerAndManagerIds.has(li.addedById)).map(toTableItem);
                const suggestedItems = list.items.filter((li) => !ownerAndManagerIds.has(li.addedById)).map(toTableItem);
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
        users
    };
}) satisfies PageServerLoad;
