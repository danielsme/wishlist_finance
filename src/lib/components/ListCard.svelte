<script lang="ts">
    import type { List, User } from "$lib/generated/prisma/client";
    import { Progress } from "@skeletonlabs/skeleton-svelte";
    import Avatar from "./Avatar.svelte";
    import Image from "./Image.svelte";
    import { getFormatter } from "$lib/i18n";
    import { formatPrice } from "$lib/price-formatter";
    import { goto } from "$app/navigation";
    import { resolve } from "$app/paths";

    interface TableItem {
        id: number;
        name: string;
        imageUrl: string | null;
        mostWanted: boolean;
        price: string | null;
        itemPrice: { id: string; value: number; currency: string } | null;
        claimed: boolean;
        purchased: boolean;
    }

    interface ListWithCounts extends Partial<Pick<List, "id" | "name" | "icon" | "iconColor" | "hideOwner">> {
        owner: Pick<User, "name" | "username" | "picture">;
        managers?: Pick<User, "id" | "name" | "username">[];
        itemCount?: number;
        claimedCount?: number;
        unapprovedCount?: number;
        items?: TableItem[];
        suggestedItems?: TableItem[];
    }

    interface Props {
        hideCount?: boolean;
        list: ListWithCounts;
        hasNewItems?: boolean;
        preventNavigate?: boolean;
        compact?: boolean;
    }

    const { hideCount = false, hasNewItems = false, list, preventNavigate = false, compact = false }: Props = $props();
    const t = getFormatter();

    let listName = $derived(list.name || $t("wishes.wishes-for", { values: { listOwner: list.owner.name } }));
    let availableCount = $derived((list.itemCount ?? 0) - (list.claimedCount ?? 0));
    let claimedPercent = $derived(
        list.itemCount && list.itemCount > 0
            ? Math.min(100, Math.round(((list.claimedCount ?? 0) / list.itemCount) * 100))
            : 0
    );
    let iconColor = $derived(list.iconColor);
    let managers = $derived(list.managers ?? []);
    let items = $derived(list.items ?? []);
    let suggestedItems = $derived(list.suggestedItems ?? []);
    let showItems = $derived(items.length > 0 || suggestedItems.length > 0);
    let clickable = $derived(showItems && !preventNavigate);
    let elementTag = $derived(preventNavigate || showItems ? "div" : "a");
    let element: HTMLElement | undefined = $state();

    $effect(() => {
        if (element && !preventNavigate && !showItems) {
            (element as unknown as HTMLLinkElement).href = `/lists/${list.id}`;
        }
    });

    const open = () => {
        if (!preventNavigate) goto(`/lists/${list.id}`);
    };

    const imageUrl = (raw: string | null): string | undefined => {
        if (!raw) return undefined;
        try {
            new URL(raw);
            return raw;
        } catch {
            if (raw.startsWith("/") || raw.endsWith("/")) return undefined;
            return resolve("/api/assets/[id]", { id: raw });
        }
    };
</script>

{#snippet itemRow(item: TableItem)}
    <tr>
        <td class="w-0">
            {#if item.mostWanted}
                <span
                    class="preset-filled-primary-500 grid size-6 place-items-center rounded-full"
                    title={$t("wishes.most-wanted")}
                >
                    <iconify-icon class="text-sm" icon="ion:star"></iconify-icon>
                </span>
            {/if}
        </td>
        <td class="w-0">
            <div class="bg-surface-300-700 grid size-6 place-items-center overflow-hidden rounded">
                <Image class="size-6 object-cover" src={imageUrl(item.imageUrl)} alt={item.name}>
                    <iconify-icon class="size-3" icon="ion:gift"></iconify-icon>
                </Image>
            </div>
        </td>
        <td>{item.name}</td>
        <td>{formatPrice(item)}</td>
        <td>
            {#if item.purchased}
                <span class="badge preset-filled-success-600-400 text-xs">{$t("wishes.purchased")}</span>
            {:else if item.claimed}
                <span class="badge preset-filled-primary-500 text-xs">{$t("wishes.claimed")}</span>
            {/if}
        </td>
    </tr>
{/snippet}

<svelte:element
    this={elementTag}
    bind:this={element}
    class={[
        "card preset-filled-surface-100-900 inset-ring-surface-200-800 inset-ring",
        showItems && "overflow-hidden",
        !preventNavigate && "card-hover"
    ]}
    role={clickable ? "button" : undefined}
    tabindex={clickable ? 0 : undefined}
    onclick={clickable ? open : undefined}
    onkeyup={clickable
        ? (e) => {
              if (e.key === "Enter") open();
          }
        : undefined}
>
    {#if list.unapprovedCount && list.unapprovedCount > 0}
        <div
            class="preset-tonal-primary border-primary-500 flex flex-row items-center gap-x-2 border-b px-2 py-1"
        >
            <iconify-icon class="text-lg" icon="ion:information-circle"></iconify-icon>
            <p class="text-sm">
                {$t("wishes.approvals-waiting", { values: { approvalCount: list.unapprovedCount } })}
            </p>
        </div>
    {/if}

    <div class={["grid grid-cols-[auto_1fr_auto] items-center", compact ? "gap-3 p-3" : "gap-4 p-4"]}>
        <div
            style="background-color: {iconColor};"
            class={[
                "text-surface-50 flex aspect-square items-center justify-center overflow-hidden rounded-full font-semibold",
                compact ? "w-10 md:w-11" : "w-12 md:w-14"
            ]}
            class:bg-primary-500={!iconColor}
        >
            <iconify-icon class="text-2xl" icon={"ion:" + (list.icon ?? "gift")}></iconify-icon>
        </div>
        <div class="flex flex-col gap-1">
            <span
                class={["text-primary-900-100 line-clamp-2 font-bold", compact ? "text-lg" : "text-xl"]}
                data-testid="list-name"
            >
                {listName}
            </span>
            {#if !list.hideOwner}
                <div class="grid grid-cols-[1.5rem_auto] items-center gap-2 text-sm md:text-base">
                    <Avatar class="text-tiny size-5 justify-self-center md:size-6" user={list.owner} />
                    <span class="text-surface-800-200" data-testid="list-owner">{list.owner.name}</span>
                </div>
            {/if}
            <div class="contents" data-testid="item-count">
                <div class="grid grid-cols-[1.5rem_auto_1fr] items-center gap-2 text-sm md:text-base">
                    {#if hideCount}
                        <iconify-icon class="justify-self-center" icon="ion:gift"></iconify-icon>
                        <span>{$t("wishes.items-requested", { values: { itemCount: list.itemCount } })}</span>
                    {:else}
                        <Progress class="relative w-fit justify-self-center" value={claimedPercent}>
                            <div class="absolute inset-0 flex items-center justify-center">
                                <iconify-icon
                                    class="flex size-2.5 items-center justify-center"
                                    height="none"
                                    icon="ion:gift"
                                    width="none"
                                ></iconify-icon>
                            </div>
                            <Progress.Circle
                                class="[--size:--spacing(5)] [--thickness:calc(var(--size)/8)] md:[--size:--spacing(6)]"
                            >
                                <Progress.CircleTrack />
                                <Progress.CircleRange />
                            </Progress.Circle>
                        </Progress>
                        <span class="font-bold">{$t("wishes.items-available", { values: { availableCount } })}</span>
                    {/if}

                    {#if hasNewItems}
                        <iconify-icon
                            class="text-primary-800-200 flex size-2 justify-center opacity-40"
                            height="none"
                            icon="ion:ellipse-sharp"
                            width="none"
                        ></iconify-icon>
                    {/if}
                </div>
            </div>
        </div>
        {#if managers.length > 0}
            <div
                class="flex items-center gap-1 self-start justify-self-end"
                data-testid="list-managers"
                title={$t("wishes.list-managers")}
            >
                <iconify-icon class="text-surface-800-200 text-sm" icon="ion:people-outline"></iconify-icon>
                <div class="flex -space-x-1.5">
                    {#each managers as manager (manager.id)}
                        <span class="bg-surface-100-900 rounded-full p-0.5" title={manager.name}>
                            <Avatar class="text-tiny size-4 md:size-5" user={manager} />
                        </span>
                    {/each}
                </div>
            </div>
        {/if}
    </div>

    {#if showItems}
        <div class="table-wrap border-surface-200-800 border-t">
            <table class="list-items table text-sm" data-testid="list-items">
                <thead>
                    <tr>
                        <th class="w-0" aria-label={$t("wishes.most-wanted")}>
                            <iconify-icon class="text-primary-500" icon="ion:star"></iconify-icon>
                        </th>
                        <th class="w-0"></th>
                        <th>{$t("wishes.item-name")}</th>
                        <th>{$t("wishes.price")}</th>
                        <th>{$t("wishes.claimed-or-purchased")}</th>
                    </tr>
                </thead>
                <tbody>
                    {#each items as item (item.id)}
                        {@render itemRow(item)}
                    {/each}
                    {#if suggestedItems.length > 0}
                        <tr data-testid="list-items-divider">
                            <td colspan="5">
                                <div
                                    class="border-surface-300-700 text-surface-600-400 mt-2 flex items-center gap-2 border-t pt-2 text-xs font-semibold tracking-wide uppercase"
                                >
                                    <iconify-icon icon="ion:people-outline"></iconify-icon>
                                    <span>{$t("wishes.added-by-others")}</span>
                                </div>
                            </td>
                        </tr>
                        {#each suggestedItems as item (item.id)}
                            {@render itemRow(item)}
                        {/each}
                    {/if}
                </tbody>
            </table>
        </div>
    {/if}
</svelte:element>

<style>
    .list-items :global(th),
    .list-items :global(td) {
        padding-top: 0.25rem;
        padding-bottom: 0.25rem;
    }
</style>
