<script lang="ts">
    import type { PageProps } from "./$types";
    import { goto } from "$app/navigation";
    import { resolve } from "$app/paths";
    import { getFormatter } from "$lib/i18n";
    import { formatNumberAsPrice } from "$lib/price-formatter";
    import Avatar from "$lib/components/Avatar.svelte";

    const { data }: PageProps = $props();
    const t = getFormatter();

    // One column per person involved in at least one of the visible lists, sorted by name.
    const people = $derived.by(() => {
        const byId = new Map<string, { userId: string; name: string }>();
        for (const list of data.lists) {
            for (const member of list.members) {
                if (!byId.has(member.userId)) {
                    byId.set(member.userId, { userId: member.userId, name: member.name });
                }
            }
        }
        return [...byId.values()].toSorted((a, b) => a.name.localeCompare(b.name));
    });

    const cellFor = (list: (typeof data.lists)[number], userId: string) =>
        list.members.find((member) => member.userId === userId);

    // Net totals per person, summed from the subtotals of every list.
    const totals = $derived.by(() => {
        const map = new Map<string, number>();
        for (const list of data.lists) {
            for (const member of list.members) {
                map.set(member.userId, (map.get(member.userId) ?? 0) + member.balance);
            }
        }
        return map;
    });

    // Sum of every list total (used for the grand total in the footer).
    const grandTotal = $derived(data.lists.reduce((accum, list) => accum + list.total, 0));

    const totalCurrency = $derived(
        data.lists.length > 0 && data.lists.every((list) => list.currency === data.lists[0].currency)
            ? data.lists[0].currency
            : (data.lists[0]?.currency ?? "")
    );

    const balanceClass = (balance: number) =>
        balance > 0 ? "text-success-500" : balance < 0 ? "text-error-500" : "";

    const nameById = $derived(new Map(people.map((person) => [person.userId, person.name])));
</script>

<div class="flex flex-wrap-reverse items-start justify-between gap-2 pb-4 print:hidden">
    <h1 class="text-2xl font-bold">{$t("finance.title")}</h1>
    <button
        class="preset-tonal-secondary inset-ring-secondary-500 btn btn-xs h-fit items-center inset-ring"
        onclick={() => goto(resolve("/finance/create"))}
    >
        <iconify-icon icon="ion:add"></iconify-icon>
        <span>{$t("finance.create-list")}</span>
    </button>
</div>

{#if data.lists.length === 0}
    <div class="flex flex-col items-center justify-center space-y-4 pt-4">
        <iconify-icon class="text-surface-400 text-6xl" icon="ion:wallet"></iconify-icon>
        <p class="text-2xl">{$t("finance.no-lists-yet")}</p>
    </div>
{:else}
    <div class="overflow-x-auto" data-testid="finance-list-container">
        <table class="table">
            <thead>
                <tr>
                    <th>{$t("finance.name")}</th>
                    <th class="text-right">{$t("finance.total")}</th>
                    {#each people as person (person.userId)}
                        <th class="text-right">
                            <div class="flex items-center justify-end gap-2">
                                <Avatar class="size-6 shrink-0" user={person} />
                                <span class="truncate">{person.name}</span>
                            </div>
                        </th>
                    {/each}
                    <th></th>
                </tr>
            </thead>
            <tbody>
                {#each data.lists as list (list.id)}
                    <tr>
                        <td>
                            <div class="flex flex-col">
                                <span class="font-bold">{list.name}</span>
                                <span class="subtext">
                                    {list.currency}
                                    ·
                                    {$t("finance.item-count", { values: { count: list.itemCount } })}
                                </span>
                            </div>
                        </td>
                        <td class="text-right align-top">
                            <span class="font-bold">{formatNumberAsPrice(list.currency, list.total)}</span>
                        </td>
                        {#each people as person (person.userId)}
                            {@const cell = cellFor(list, person.userId)}
                            <td class="text-right align-top">
                                {#if cell}
                                    <div class="flex flex-col items-end">
                                        <span class="font-bold {balanceClass(cell.balance)}">
                                            {formatNumberAsPrice(list.currency, cell.balance)}
                                        </span>
                                        <span class="subtext">{cell.percentage}%</span>
                                    </div>
                                {:else}
                                    <span class="subtext">—</span>
                                {/if}
                            </td>
                        {/each}
                        <td class="text-right">
                            <a
                                class="btn btn-icon preset-tonal"
                                href={resolve("/finance/[id]", { id: list.id })}
                                aria-label={$t("finance.edit-list")}
                                title={$t("finance.edit-list")}
                            >
                                <iconify-icon icon="ion:create-outline"></iconify-icon>
                            </a>
                        </td>
                    </tr>
                {/each}
            </tbody>
            <tfoot>
                <tr class="font-bold">
                    <td>{$t("finance.total")}</td>
                    <td class="text-right">{formatNumberAsPrice(totalCurrency, grandTotal)}</td>
                    {#each people as person (person.userId)}
                        {@const total = totals.get(person.userId) ?? 0}
                        <td class="text-right">
                            <span class={balanceClass(total)}>{formatNumberAsPrice(totalCurrency, total)}</span>
                        </td>
                    {/each}
                    <td></td>
                </tr>
            </tfoot>
        </table>
    </div>
    <p class="subtext pt-2">{$t("finance.balance-explainer")}</p>

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 mt-4 flex flex-col gap-4 p-4 inset-ring">
        <h2 class="text-lg font-bold">{$t("finance.reimbursements")}</h2>
        {#if data.reimbursements.length === 0}
            <p class="text-success-500 flex items-center gap-2">
                <iconify-icon icon="ion:checkmark-circle"></iconify-icon>
                <span>{$t("finance.no-reimbursements")}</span>
            </p>
        {:else}
            <div class="overflow-x-auto">
                <table class="table">
                    <thead>
                        <tr>
                            <th>{$t("finance.from")}</th>
                            <th>{$t("finance.to")}</th>
                            <th class="text-right">{$t("finance.amount")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#each data.reimbursements as reimbursement, index (index)}
                            <tr>
                                <td>{nameById.get(reimbursement.fromUserId) ?? ""}</td>
                                <td>{nameById.get(reimbursement.toUserId) ?? ""}</td>
                                <td class="text-right font-bold">
                                    {formatNumberAsPrice(totalCurrency, reimbursement.amount)}
                                </td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>
        {/if}
    </section>
{/if}

<svelte:head>
    <title>{$t("finance.title")}</title>
</svelte:head>
