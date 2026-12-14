<script lang="ts">
    import type { PageProps } from "./$types";
    import { goto } from "$app/navigation";
    import { resolve } from "$app/paths";
    import { getFormatter } from "$lib/i18n";
    import { formatNumberAsPrice } from "$lib/price-formatter";
    import Avatar from "$lib/components/Avatar.svelte";
    import { Progress } from "@skeletonlabs/skeleton-svelte";

    const { data }: PageProps = $props();
    const t = getFormatter();

    // Collapsible state for the gift targets section.
    let giftTargetsOpen = $state(true);

    // Collapsible state and calculation mode for the reimbursements section.
    let reimbursementsOpen = $state(true);
    let smartMode = $state(false);

    // Target linked to each finance list, so the table can show the budget status next to the total.
    const targetByListId = $derived(new Map(data.targetByListId));

    // One column per person involved in at least one of the visible lists, sorted by name.
    const people = $derived.by(() => {
        const byKey = new Map<string, { key: string; name: string }>();
        for (const list of data.lists) {
            for (const member of list.members) {
                if (!byKey.has(member.key)) {
                    byKey.set(member.key, { key: member.key, name: member.name });
                }
            }
        }
        return [...byKey.values()].toSorted((a, b) => a.name.localeCompare(b.name));
    });

    const cellFor = (list: (typeof data.lists)[number], key: string) =>
        list.members.find((member) => member.key === key);

    // Net totals per person, summed from the subtotals of every list.
    const totals = $derived.by(() => {
        const map = new Map<string, number>();
        for (const list of data.lists) {
            for (const member of list.members) {
                map.set(member.key, (map.get(member.key) ?? 0) + member.balance);
            }
        }
        return map;
    });

    // Sum of every list total (used for the grand total in the footer).
    const grandTotal = $derived(data.lists.reduce((accum, list) => accum + list.total, 0));

    const totalCurrency = $derived(
        data.lists.length > 0 && data.lists.every((list) => list.currency === data.lists[0].currency)
            ? data.lists[0].currency
            : data.defaultCurrency
    );

    const balanceClass = (balance: number) => (balance > 0 ? "text-success-500" : balance < 0 ? "text-error-500" : "");

    const nameById = $derived(new Map(people.map((person) => [person.key, person.name])));

    const budgetProgress = (target: (typeof data.targets)[number] | undefined) => {
        if (!target || target.targetAmount <= 0) return null;
        return Math.min(100, Math.round((target.total / target.targetAmount) * 100));
    };

    // Dashboard summary numbers.
    const totalBudget = $derived(data.targets.reduce((accum, t) => accum + t.targetAmount, 0));
    const totalSpent = $derived(data.targets.reduce((accum, t) => accum + t.total, 0));
    const reachedCount = $derived(data.targets.filter((t) => t.reached).length);

    const overallProgress = $derived(totalBudget > 0 ? Math.min(100, Math.round((totalSpent / totalBudget) * 100)) : 0);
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

<!-- Summary stat cards -->
<div class="grid grid-cols-2 gap-3 pb-4 md:grid-cols-4 print:hidden">
    <div class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-1 p-3 inset-ring">
        <div class="text-surface-500-400 flex items-center gap-2">
            <iconify-icon icon="ion:gift"></iconify-icon>
            <span class="text-xs font-semibold tracking-wide uppercase">{$t("finance.gift-targets")}</span>
        </div>
        <span class="text-2xl font-bold">
            {$t("finance.gift-targets-count", { values: { count: data.targets.length } })}
        </span>
        <span class="subtext text-xs">
            {$t("finance.reached-count", { values: { count: reachedCount } })}
        </span>
    </div>
    <div class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-1 p-3 inset-ring">
        <div class="text-surface-500-400 flex items-center gap-2">
            <iconify-icon icon="ion:wallet"></iconify-icon>
            <span class="text-xs font-semibold tracking-wide uppercase">{$t("finance.total-budget")}</span>
        </div>
        <span class="text-2xl font-bold">{formatNumberAsPrice(totalCurrency, totalBudget)}</span>
        <div class="mt-1">
            <Progress value={overallProgress} max={100} />
        </div>
    </div>
    <div class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-1 p-3 inset-ring">
        <div class="text-surface-500-400 flex items-center gap-2">
            <iconify-icon icon="ion:cart"></iconify-icon>
            <span class="text-xs font-semibold tracking-wide uppercase">{$t("finance.total-spent")}</span>
        </div>
        <span class="text-2xl font-bold">{formatNumberAsPrice(totalCurrency, totalSpent)}</span>
        <span class="subtext text-xs">{overallProgress}%</span>
    </div>
    <div class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-1 p-3 inset-ring">
        <div class="text-surface-500-400 flex items-center gap-2">
            <iconify-icon icon="ion:list"></iconify-icon>
            <span class="text-xs font-semibold tracking-wide uppercase">{$t("finance.finance-lists")}</span>
        </div>
        <span class="text-2xl font-bold">{$t("finance.lists-count", { values: { count: data.lists.length } })}</span>
        <span class="subtext text-xs">{formatNumberAsPrice(totalCurrency, grandTotal)}</span>
    </div>
</div>

<!-- Gift targets dashboard (collapsible) -->
<section
    class="card preset-filled-surface-100-900 inset-ring-surface-200-800 mb-4 flex flex-col inset-ring print:hidden"
    data-testid="gift-targets-section"
>
    <button
        class="hover:bg-surface-200-800 flex w-full items-center justify-between gap-2 p-4 text-left transition-colors"
        onclick={() => (giftTargetsOpen = !giftTargetsOpen)}
        aria-expanded={giftTargetsOpen}
        aria-label={$t("finance.toggle-gift-targets")}
    >
        <div class="flex items-center gap-2">
            <iconify-icon class="text-primary-500 text-xl" icon="ion:gift"></iconify-icon>
            <h2 class="text-lg font-bold">{$t("finance.gift-targets")}</h2>
            <span class="badge preset-tonal text-xs">
                {$t("finance.gift-targets-count", { values: { count: data.targets.length } })}
            </span>
        </div>
        <iconify-icon
            class="text-surface-500-400 transition-transform duration-200"
            class:rotate-180={giftTargetsOpen}
            icon="ion:chevron-down"
        ></iconify-icon>
    </button>

    {#if giftTargetsOpen}
        <div class="border-surface-200-800 flex flex-col gap-4 border-t p-4">
            <p class="subtext text-sm">{$t("finance.gift-targets-hint")}</p>

            {#if data.targets.length === 0}
                <p class="subtext">{$t("finance.no-gift-targets")}</p>
            {:else}
                <div class="overflow-x-auto">
                    <table class="table" data-testid="gift-targets">
                        <thead>
                            <tr>
                                <th>{$t("finance.name")}</th>
                                <th class="text-right">{$t("finance.target-budget")}</th>
                                <th class="text-right">{$t("finance.amount-spent")}</th>
                                <th class="w-1/3 text-right">{$t("finance.budget-status")}</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each data.targets as target (target.id)}
                                {@const progress = budgetProgress(target)}
                                <tr>
                                    <td class="font-bold">{target.name}</td>
                                    <td class="text-right">
                                        <form
                                            method="POST"
                                            action="?/updateTarget"
                                            class="flex items-center justify-end gap-2"
                                        >
                                            <input type="hidden" name="id" value={target.id} />
                                            <input type="hidden" name="currency" value={target.currency} />
                                            <input
                                                class="input input-sm w-28 text-right"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                name="targetAmount"
                                                value={(target.targetAmount / 100).toFixed(2)}
                                                onchange={(e) =>
                                                    (e.currentTarget.form as HTMLFormElement).requestSubmit()}
                                            />
                                            <span class="subtext">{target.currency}</span>
                                        </form>
                                    </td>
                                    <td class="text-right">{formatNumberAsPrice(target.currency, target.total)}</td>
                                    <td class="text-right">
                                        {#if progress === null}
                                            <span class="subtext">—</span>
                                        {:else}
                                            <div class="flex flex-col items-end gap-1">
                                                <Progress value={progress} max={100} class="w-full" />
                                                {#if target.reached}
                                                    <span class="badge preset-filled-success-600-400 text-xs">
                                                        <iconify-icon icon="ion:checkmark-circle"></iconify-icon>
                                                        {$t("finance.budget-reached")}
                                                    </span>
                                                {:else}
                                                    <span class="subtext text-xs">{progress}%</span>
                                                {/if}
                                            </div>
                                        {/if}
                                    </td>
                                    <td class="text-right">
                                        <form method="POST" action="?/deleteTarget" class="inline">
                                            <input type="hidden" name="id" value={target.id} />
                                            <button
                                                class="btn btn-icon btn-icon-sm preset-tonal-error"
                                                type="submit"
                                                title={$t("finance.remove-target")}
                                                aria-label={$t("finance.remove-target")}
                                            >
                                                <iconify-icon icon="ion:trash-outline"></iconify-icon>
                                            </button>
                                        </form>
                                    </td>
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                </div>
            {/if}

            <!-- Add a new gift target -->
            <form
                method="POST"
                action="?/addTarget"
                class="border-surface-200-800 flex flex-wrap items-end gap-2 border-t pt-3"
            >
                <div class="flex flex-col gap-1">
                    <label class="text-xs font-semibold" for="target-member">
                        {$t("finance.who-is-this-gift-for")}
                    </label>
                    <select class="input input-sm" id="target-member" name="member">
                        <option value="">{$t("finance.custom-person")}</option>
                        {#each data.groupMembers as member (member.id)}
                            <option value={"user:" + member.id}>{member.name}</option>
                        {/each}
                    </select>
                </div>
                <div class="flex flex-col gap-1">
                    <label class="text-xs font-semibold" for="target-name">{$t("finance.person-name")}</label>
                    <input
                        class="input input-sm"
                        id="target-name"
                        type="text"
                        name="name"
                        placeholder={$t("finance.person-name-placeholder")}
                    />
                </div>
                <div class="flex flex-col gap-1">
                    <label class="text-xs font-semibold" for="target-amount">{$t("finance.target-budget")}</label>
                    <input
                        class="input input-sm w-28"
                        id="target-amount"
                        type="number"
                        min="0"
                        step="0.01"
                        name="targetAmount"
                        value="0"
                    />
                </div>
                <div class="flex flex-col gap-1">
                    <label class="text-xs font-semibold" for="target-currency">{$t("finance.currency")}</label>
                    <input
                        class="input input-sm w-20"
                        id="target-currency"
                        type="text"
                        name="currency"
                        value={data.defaultCurrency}
                        maxlength="3"
                    />
                </div>
                <button class="preset-filled-secondary-500 btn btn-sm" type="submit">
                    <iconify-icon icon="ion:add"></iconify-icon>
                    <span>{$t("finance.add-target")}</span>
                </button>
            </form>
        </div>
    {/if}
</section>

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
                    <th class="w-1/4 text-right">{$t("finance.budget")}</th>
                    {#each people as person (person.key)}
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
                    {@const target = targetByListId.get(list.id)}
                    {@const progress = budgetProgress(target)}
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
                        <td class="text-right align-top">
                            {#if target}
                                <div class="flex flex-col items-end gap-1">
                                    {#if target.reached}
                                        <span class="badge preset-filled-success-600-400 text-xs">
                                            <iconify-icon icon="ion:checkmark-circle"></iconify-icon>
                                            {$t("finance.budget-reached")}
                                        </span>
                                    {:else if progress !== null}
                                        <Progress value={progress} max={100} class="w-full" />
                                        <span class="subtext text-xs">{progress}%</span>
                                    {/if}
                                    <span class="subtext text-xs">
                                        {formatNumberAsPrice(target.currency, target.total)} /
                                        {formatNumberAsPrice(target.currency, target.targetAmount)}
                                    </span>
                                </div>
                            {:else}
                                <span class="subtext">—</span>
                            {/if}
                        </td>
                        {#each people as person (person.key)}
                            {@const cell = cellFor(list, person.key)}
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
                    <td></td>
                    {#each people as person (person.key)}
                        {@const total = totals.get(person.key) ?? 0}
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

    <section
        class="card preset-filled-surface-100-900 inset-ring-surface-200-800 mt-4 flex flex-col inset-ring"
        data-testid="reimbursements-section"
    >
        <button
            class="hover:bg-surface-200-800 flex w-full items-center justify-between gap-2 p-4 text-left transition-colors"
            onclick={() => (reimbursementsOpen = !reimbursementsOpen)}
            aria-expanded={reimbursementsOpen}
            aria-label={$t("finance.reimbursements")}
        >
            <div class="flex items-center gap-2">
                <iconify-icon class="text-primary-500 text-xl" icon="ion:swap-horizontal"></iconify-icon>
                <h2 class="text-lg font-bold">{$t("finance.reimbursements")}</h2>
                <span class="badge preset-tonal text-xs">
                    {smartMode ? $t("finance.reimbursements-smart") : $t("finance.reimbursements-standard")}
                </span>
            </div>
            <iconify-icon
                class="text-surface-500-400 transition-transform duration-200"
                class:rotate-180={reimbursementsOpen}
                icon="ion:chevron-down"
            ></iconify-icon>
        </button>

        {#if reimbursementsOpen}
            <div class="border-surface-200-800 flex flex-col gap-4 border-t p-4">
                <div class="flex flex-wrap items-center gap-2">
                    <div class="rounded-container border-surface-200-800 flex overflow-hidden border">
                        <button
                            class={[
                                "btn btn-sm",
                                !smartMode && "preset-filled-secondary-500",
                                smartMode && "preset-tonal"
                            ]}
                            onclick={() => (smartMode = false)}
                            type="button"
                        >
                            {$t("finance.reimbursements-standard")}
                        </button>
                        <button
                            class={[
                                "btn btn-sm",
                                smartMode && "preset-filled-secondary-500",
                                !smartMode && "preset-tonal"
                            ]}
                            onclick={() => (smartMode = true)}
                            type="button"
                        >
                            {$t("finance.reimbursements-smart")}
                        </button>
                    </div>
                    <span class="subtext text-xs">
                        {smartMode
                            ? $t("finance.reimbursements-smart-hint")
                            : $t("finance.reimbursements-standard-hint")}
                    </span>
                </div>

                {#if (smartMode ? data.smartReimbursements : data.reimbursements).length === 0}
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
                                {#each smartMode ? data.smartReimbursements : data.reimbursements as reimbursement, index (index)}
                                    <tr>
                                        <td>{nameById.get(reimbursement.fromKey) ?? ""}</td>
                                        <td>{nameById.get(reimbursement.toKey) ?? ""}</td>
                                        <td class="text-right font-bold">
                                            {formatNumberAsPrice(totalCurrency, reimbursement.amount)}
                                        </td>
                                    </tr>
                                {/each}
                            </tbody>
                        </table>
                    </div>
                {/if}
            </div>
        {/if}
    </section>
{/if}

<svelte:head>
    <title>{$t("finance.title")}</title>
</svelte:head>
