<script lang="ts">
    import type { PageProps } from "./$types";
    import { enhance } from "$app/forms";
    import { page } from "$app/state";
    import { goto } from "$app/navigation";
    import { resolve } from "$app/paths";
    import { getFormatter } from "$lib/i18n";
    import { formatNumberAsPrice, getMinorUnits } from "$lib/price-formatter";
    import { toaster } from "$lib/components/toaster";
    import Avatar from "$lib/components/Avatar.svelte";
    import CurrencyInput from "$lib/components/CurrencyInput.svelte";
    import ConfirmModal from "$lib/components/modals/ConfirmModal.svelte";

    const { data }: PageProps = $props();
    const t = getFormatter();

    // Editable split percentages, keyed by finance member id. Kept as overrides (instead of a copy of
    // the members) so the row list can follow the server data when a member is added or removed.
    let percentageInputs = $state<Record<string, number>>({});

    // The wishlist whose claimed/purchased items are imported into this finance list ("" means no import).
    // svelte-ignore state_referenced_locally
    let importListId = $state(data.importListId ?? "");

    // Inline editing of the finance list name.
    let editingName = $state(false);
    let nameInput = $state("");

    // Editable effective prices, keyed by finance item id (major units as string).
    let priceInputs = $state<Record<string, string>>({});

    // Editable payers, keyed by finance item id. Kept as state so a re-render does not reset the
    // user's selection back to the stored value before the form is submitted.
    let paidByInputs = $state<Record<string, string>>({});

    // Editable quantities, keyed by finance item id.
    let quantityInputs = $state<Record<string, string>>({});

    // Collapsible / toggled sections.
    let showExtraForm = $state(false);
    let showPercentages = $state(false);

    let itemName = $state("");
    let itemPrice = $state<number | null>(null);
    // Only registered members can be payers because a finance item always references a user.
    const payers = $derived(data.members.filter((member) => member.userId));
    // svelte-ignore state_referenced_locally
    let itemPaidBy = $state(
        payers.some((member) => member.userId === data.currentUserId) ? data.currentUserId : (payers[0]?.userId ?? "")
    );

    let deleteForms: Record<string, HTMLFormElement> = $state({});
    let deleteListForm: HTMLFormElement | undefined = $state();

    const memberNames = $derived(new Map(data.members.map((member) => [member.id, member.name])));
    const nameOf = (memberId: string) => memberNames.get(memberId) ?? "";

    const memberPercentage = (member: { id: string; percentage: number }) =>
        percentageInputs[member.id] ?? member.percentage;

    const handlePercentageInput = (event: Event, memberId: string) => {
        const value = Number((event.currentTarget as HTMLInputElement).value);
        percentageInputs[memberId] = Number.isFinite(value) ? value : 0;
    };

    const percentageTotal = $derived(
        Math.round(data.members.reduce((accum, member) => accum + (Number(memberPercentage(member)) || 0), 0) * 100) /
            100
    );

    // People that can still be added to the list (registered members and wishlists not already in it).
    const addableUsers = $derived(
        data.groupMembers.filter((candidate) => !data.members.some((member) => member.userId === candidate.id))
    );
    const addableWishlists = $derived(
        data.wishlists.filter((wishlist) => !data.members.some((member) => member.name === wishlist.name))
    );

    let addMemberSelection = $state("");
    let addMemberName = $state("");

    // svelte-ignore state_referenced_locally
    const priceDivisor = getMinorUnits(1, data.list.currency);
    const fractionDigits = Math.round(Math.log10(priceDivisor));
    const formatAmount = (amount: number) => formatNumberAsPrice(data.list.currency, amount);
    const editablePrice = (minor: number) => (minor / priceDivisor).toFixed(fractionDigits);
    const priceValue = (item: { id: string; price: number }) => priceInputs[item.id] ?? editablePrice(item.price);
    const originalPrice = (item: { originalPrice: number | null; originalCurrency: string | null }) =>
        item.originalPrice == null
            ? null
            : formatNumberAsPrice(item.originalCurrency ?? data.list.currency, item.originalPrice);

    const handlePriceInput = (event: Event, itemId: string) => {
        priceInputs[itemId] = (event.currentTarget as HTMLInputElement).value;
    };

    const paidByValue = (item: { id: string; paidById: string }) => paidByInputs[item.id] ?? item.paidById;
    const handlePaidByChange = (event: Event, itemId: string) => {
        paidByInputs[itemId] = (event.currentTarget as HTMLSelectElement).value;
    };

    const quantityValue = (item: { id: string; quantity: number }) => quantityInputs[item.id] ?? String(item.quantity);
    const handleQuantityInput = (event: Event, itemId: string) => {
        quantityInputs[itemId] = (event.currentTarget as HTMLInputElement).value;
    };

    // Subtotal of a line (in minor units) reflecting what is currently typed in the price/quantity inputs.
    const lineSubtotal = (item: { id: string; price: number; quantity: number }) => {
        const typedPrice = Number(priceValue(item));
        const typedQuantity = Number(quantityValue(item));
        const price = Number.isFinite(typedPrice) ? Math.round(typedPrice * priceDivisor) : item.price;
        const quantity = Number.isInteger(typedQuantity) && typedQuantity > 0 ? typedQuantity : item.quantity;
        return price * quantity;
    };

    const liveTotal = $derived(
        data.items.filter((item) => !item.excluded).reduce((accum, item) => accum + lineSubtotal(item), 0)
    );

    $effect(() => {
        importListId = data.importListId ?? "";
    });

    $effect(() => {
        if (page.form && page.form.success === false && page.form.error) {
            toaster.error({ description: page.form.error });
        }
    });
</script>

<div class="flex flex-wrap-reverse items-start justify-between gap-2 pb-4 print:hidden">
    <div class="flex min-w-0 flex-col">
        <button
            class="text-primary-500 flex w-fit items-center gap-1 text-sm"
            onclick={() => goto(resolve("/finance"))}
            type="button"
        >
            <iconify-icon icon="ion:chevron-back"></iconify-icon>
            <span>{$t("finance.back")}</span>
        </button>
        {#if editingName}
            <form
                method="POST"
                action="?/rename"
                class="flex flex-wrap items-center gap-2"
                use:enhance={() =>
                    async ({ result, update }) => {
                        await update();
                        if (result.type === "success") {
                            editingName = false;
                            toaster.success({ description: $t("finance.name-updated") });
                        }
                    }}
            >
                <input name="name" class="input w-64" bind:value={nameInput} required maxlength="120" />
                <button class="preset-filled-primary-500 btn btn-icon" type="submit" aria-label={$t("general.save")}>
                    <iconify-icon icon="ion:checkmark"></iconify-icon>
                </button>
                <button
                    class="preset-tonal btn btn-icon"
                    type="button"
                    aria-label={$t("general.cancel")}
                    onclick={() => (editingName = false)}
                >
                    <iconify-icon icon="ion:close"></iconify-icon>
                </button>
            </form>
        {:else}
            <div class="flex items-center gap-2">
                <h1 class="text-2xl font-bold">{data.list.name}</h1>
                {#if data.isOwner}
                    <button
                        class="text-primary-500 hover:text-primary-300 btn btn-icon"
                        type="button"
                        aria-label={$t("finance.rename-list")}
                        title={$t("finance.rename-list")}
                        onclick={() => {
                            nameInput = data.list.name;
                            editingName = true;
                        }}
                    >
                        <iconify-icon icon="ion:create-outline"></iconify-icon>
                    </button>
                {/if}
            </div>
        {/if}
        <span class="subtext">
            {data.list.currency}
            ·
            {$t("finance.member-count", { values: { count: data.members.length } })}
            ·
            {$t("finance.item-count", { values: { count: data.items.length } })}
        </span>
    </div>

    {#if data.isOwner}
        <form method="POST" action="?/delete" bind:this={deleteListForm}></form>
        <ConfirmModal onConfirm={() => deleteListForm?.requestSubmit()}>
            {#snippet trigger(props)}
                <button {...props} class="preset-tonal-error inset-ring-error-500 btn inset-ring" type="button">
                    <iconify-icon icon="ion:trash"></iconify-icon>
                    <span>{$t("finance.delete-list")}</span>
                </button>
            {/snippet}
            {#snippet description()}
                {$t("finance.delete-list-confirmation")}
            {/snippet}
        </ConfirmModal>
    {/if}
</div>

<div class="flex flex-col gap-6">
    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <div class="flex flex-col">
            <h2 class="text-lg font-bold">{$t("finance.who-is-this-list-for")}</h2>
            <p class="subtext">{$t("finance.import-list-hint")}</p>
        </div>
        <form
            method="POST"
            action="?/setImportList"
            use:enhance={() =>
                async ({ result, update }) => {
                    await update();
                    if (result.type === "success") {
                        toaster.success({ description: $t("finance.import-user-saved") });
                    }
                }}
        >
            <label class="label w-full sm:w-80" for="importListId">
                <span>{$t("finance.import-list")}</span>
                <select
                    id="importListId"
                    name="listId"
                    class="select"
                    bind:value={importListId}
                    onchange={(event) => (event.currentTarget as HTMLSelectElement).form?.requestSubmit()}
                >
                    <option value="">{$t("finance.import-none")}</option>
                    {#each data.wishlists as wishlist (wishlist.id)}
                        <option value={wishlist.id}>{wishlist.name}</option>
                    {/each}
                </select>
            </label>
            <noscript>
                <button class="preset-filled-primary-500 btn mt-2" type="submit">{$t("finance.import-list")}</button>
            </noscript>
        </form>
    </section>

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <div class="flex flex-col">
            <h2 class="text-lg font-bold">{$t("finance.expenses")}</h2>
            <p class="subtext">{$t("finance.expenses-hint")}</p>
        </div>

        {#if data.items.length === 0}
            <p class="subtext">{data.importListId ? $t("finance.no-claimed-items") : $t("finance.no-user-selected")}</p>
        {:else}
            <div class="overflow-x-auto">
                <table class="table">
                    <thead>
                        <tr>
                            <th>{$t("finance.item-column")}</th>
                            <th>{$t("finance.paid-by")}</th>
                            <th class="text-right">{$t("finance.original-price")}</th>
                            <th class="text-center">{$t("finance.link")}</th>
                            <th class="text-right">{$t("finance.quantity")}</th>
                            <th class="text-right">{$t("finance.amount-spent")}</th>
                            <th class="text-right">{$t("finance.subtotal")}</th>
                            <th class="text-right">{$t("finance.actions")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#each data.items as item (item.id)}
                            <tr class={item.excluded ? "opacity-50" : ""}>
                                <td>
                                    <div class="flex items-center gap-2">
                                        <span class="truncate font-bold {item.excluded ? 'line-through' : ''}">
                                            {item.name}
                                        </span>
                                        {#if item.claimId}
                                            <iconify-icon
                                                class="text-primary-500 shrink-0"
                                                icon="ion:bag-check"
                                                title={$t("finance.imported")}
                                            ></iconify-icon>
                                        {/if}
                                        {#if item.excluded}
                                            <span class="badge preset-tonal-warning shrink-0">
                                                {$t("finance.excluded")}
                                            </span>
                                        {/if}
                                    </div>
                                </td>
                                <td>
                                    <select
                                        form="prices-form"
                                        class="select min-w-32"
                                        name={`paidBy:${item.id}`}
                                        value={paidByValue(item)}
                                        onchange={(event) => handlePaidByChange(event, item.id)}
                                    >
                                        {#each payers as payer (payer.id)}
                                            <option value={payer.userId}>{payer.name}</option>
                                        {/each}
                                    </select>
                                </td>
                                <td class="text-right">
                                    {#if originalPrice(item) == null}
                                        <span class="subtext">—</span>
                                    {:else}
                                        {@const formatted = originalPrice(item)}
                                        <span class="subtext">{formatted}</span>
                                    {/if}
                                </td>
                                <td class="text-center">
                                    {#if item.url}
                                        <a
                                            class="btn btn-icon preset-tonal"
                                            href={item.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label={$t("finance.open-link")}
                                            title={$t("finance.open-link")}
                                        >
                                            <iconify-icon icon="ion:open-outline"></iconify-icon>
                                        </a>
                                    {:else}
                                        <span class="subtext">—</span>
                                    {/if}
                                </td>
                                <td class="text-right">
                                    <input
                                        form="prices-form"
                                        class="input w-20 text-right"
                                        type="number"
                                        min="1"
                                        step="1"
                                        name={`quantity:${item.id}`}
                                        value={quantityValue(item)}
                                        oninput={(event) => handleQuantityInput(event, item.id)}
                                    />
                                </td>
                                <td class="text-right">
                                    <input
                                        form="prices-form"
                                        class="input w-28 text-right"
                                        type="number"
                                        min="0"
                                        step="any"
                                        name={`price:${item.id}`}
                                        value={priceValue(item)}
                                        oninput={(event) => handlePriceInput(event, item.id)}
                                    />
                                </td>
                                <td class="text-right font-bold">{formatAmount(lineSubtotal(item))}</td>
                                <td>
                                    <div class="flex justify-end gap-1">
                                        <form
                                            method="POST"
                                            action="?/toggleItemExcluded"
                                            use:enhance={() =>
                                                async ({ update }) => {
                                                    await update();
                                                }}
                                        >
                                            <input type="hidden" name="itemId" value={item.id} />
                                            <button
                                                class="btn btn-icon preset-tonal"
                                                type="submit"
                                                aria-label={item.excluded
                                                    ? $t("finance.include-item")
                                                    : $t("finance.exclude-item")}
                                                title={item.excluded
                                                    ? $t("finance.include-item")
                                                    : $t("finance.exclude-item")}
                                            >
                                                <iconify-icon
                                                    icon={item.excluded ? "ion:eye-off-outline" : "ion:eye-outline"}
                                                ></iconify-icon>
                                            </button>
                                        </form>

                                        {#if !item.claimId && (data.isOwner || item.addedById === data.currentUserId)}
                                            <form method="POST" action="?/deleteItem" bind:this={deleteForms[item.id]}>
                                                <input type="hidden" name="itemId" value={item.id} />
                                            </form>
                                            <ConfirmModal onConfirm={() => deleteForms[item.id]?.requestSubmit()}>
                                                {#snippet trigger(props)}
                                                    <button
                                                        {...props}
                                                        class="text-error-500 hover:text-error-300 btn btn-icon"
                                                        type="button"
                                                        aria-label={$t("finance.delete-item")}
                                                        title={$t("finance.delete-item")}
                                                    >
                                                        <iconify-icon icon="ion:trash"></iconify-icon>
                                                    </button>
                                                {/snippet}
                                                {#snippet description()}
                                                    {$t("finance.delete-item-confirmation", {
                                                        values: { name: item.name }
                                                    })}
                                                {/snippet}
                                            </ConfirmModal>
                                        {/if}
                                    </div>
                                </td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>

            <form
                id="prices-form"
                method="POST"
                action="?/updateItems"
                use:enhance={() =>
                    async ({ result, update }) => {
                        await update();
                        if (result.type === "success") {
                            toaster.success({ description: $t("finance.prices-saved") });
                        }
                    }}
            >
                <div class="border-surface-200-800 flex items-center justify-between border-t pt-3 font-bold">
                    <span>{$t("finance.total")}</span>
                    <span>{formatAmount(liveTotal)}</span>
                </div>
                <div class="flex flex-wrap items-center justify-end gap-3 pt-3">
                    <button class="preset-tonal btn" type="button" onclick={() => (showExtraForm = !showExtraForm)}>
                        <iconify-icon icon={showExtraForm ? "ion:close" : "ion:add"}></iconify-icon>
                        <span>{$t("finance.add-extra-expense")}</span>
                    </button>
                    <button class="preset-filled-primary-500 btn" type="submit">
                        <iconify-icon icon="ion:save"></iconify-icon>
                        <span>{$t("finance.save-prices")}</span>
                    </button>
                </div>
            </form>
        {/if}
    </section>

    {#if showExtraForm}
        <section
            class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring"
        >
            <h2 class="text-lg font-bold">{$t("finance.add-extra-expense")}</h2>
            <form
                method="POST"
                action="?/addItem"
                class="grid grid-cols-1 gap-4 md:grid-cols-3"
                use:enhance={() =>
                    async ({ result, update }) => {
                        await update();
                        if (result.type === "success") {
                            itemName = "";
                            itemPrice = null;
                            itemPaidBy = data.currentUserId;
                            toaster.success({ description: $t("finance.extra-expense-added") });
                        }
                    }}
            >
                <label class="label" for="itemName">
                    <span>{$t("finance.extra-expense-name")}</span>
                    <input
                        id="itemName"
                        name="name"
                        class="input"
                        type="text"
                        required
                        maxlength="200"
                        bind:value={itemName}
                    />
                </label>

                <label class="label">
                    <span>{$t("finance.amount-spent")}</span>
                    <CurrencyInput name="price" id="itemPrice" currency={data.list.currency} bind:value={itemPrice} />
                </label>

                <label class="label" for="itemPaidBy">
                    <span>{$t("finance.paid-by")}</span>
                    <select id="itemPaidBy" name="paidById" class="select" bind:value={itemPaidBy}>
                        {#each payers as payer (payer.id)}
                            <option value={payer.userId}>{payer.name}</option>
                        {/each}
                    </select>
                </label>

                <div class="col-span-full flex justify-end">
                    <button class="preset-filled-primary-500 btn" type="submit">
                        <iconify-icon icon="ion:add"></iconify-icon>
                        <span>{$t("finance.add-extra-expense")}</span>
                    </button>
                </div>
            </form>
        </section>
    {/if}

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <button
            class="flex items-center justify-between gap-2 text-left"
            type="button"
            onclick={() => (showPercentages = !showPercentages)}
            aria-expanded={showPercentages}
        >
            <h2 class="text-lg font-bold">{$t("finance.members-percentages")}</h2>
            <iconify-icon icon={showPercentages ? "ion:chevron-up" : "ion:chevron-down"}></iconify-icon>
        </button>

        {#if showPercentages}
            <form
                id="percentages-form"
                method="POST"
                action="?/updatePercentages"
                use:enhance={() =>
                    async ({ result, update }) => {
                        await update();
                        if (result.type === "success") {
                            percentageInputs = {};
                            toaster.success({ description: $t("finance.percentages-saved") });
                        }
                    }}
            ></form>

            <div class="flex flex-col gap-3">
                {#each data.members as member (member.id)}
                    <div class="flex items-center gap-3">
                        <Avatar class="size-9 shrink-0" user={member} />
                        <span class="grow truncate">{member.name}</span>
                        {#if data.isOwner}
                            <div class="input-group w-28">
                                <input
                                    form="percentages-form"
                                    class="ig-input text-right"
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.01"
                                    name={`percentage:${member.id}`}
                                    value={memberPercentage(member)}
                                    oninput={(event) => handlePercentageInput(event, member.id)}
                                />
                                <span class="ig-cell preset-tonal">%</span>
                            </div>
                        {:else}
                            <span class="w-24 text-right font-bold">{member.percentage}%</span>
                        {/if}
                        {#if data.isOwner && member.userId !== data.list.ownerId}
                            <form
                                method="POST"
                                action="?/removeMember"
                                use:enhance={() =>
                                    async ({ result, update }) => {
                                        await update();
                                        if (result.type === "success") {
                                            percentageInputs = {};
                                        }
                                    }}
                            >
                                <input type="hidden" name="memberId" value={member.id} />
                                <button
                                    class="text-error-500 hover:text-error-300 btn btn-icon"
                                    type="submit"
                                    aria-label={$t("finance.remove")}
                                    title={$t("finance.remove")}
                                >
                                    <iconify-icon icon="ion:trash"></iconify-icon>
                                </button>
                            </form>
                        {/if}
                    </div>
                {/each}
            </div>

            {#if data.isOwner}
                <div
                    class="flex items-center justify-end gap-4 text-sm font-bold {Math.abs(percentageTotal - 100) <= 0.001
                        ? 'text-success-500'
                        : 'text-error-500'}"
                >
                    <span>{$t("finance.percentage-total")}: {percentageTotal}%</span>
                    <button
                        form="percentages-form"
                        class="preset-filled-primary-500 btn"
                        type="submit"
                        disabled={Math.abs(percentageTotal - 100) > 0.001}
                    >
                        <iconify-icon icon="ion:save"></iconify-icon>
                        <span>{$t("finance.save-percentages")}</span>
                    </button>
                </div>
                {#if Math.abs(percentageTotal - 100) > 0.001}
                    <p class="text-error-500 text-sm">{$t("finance.percentages-must-equal-100")}</p>
                {/if}

                <form
                    method="POST"
                    action="?/addMember"
                    class="border-surface-200-800 flex flex-col gap-3 border-t pt-4"
                    use:enhance={() =>
                        async ({ result, update }) => {
                            await update();
                            if (result.type === "success") {
                                percentageInputs = {};
                                addMemberSelection = "";
                                addMemberName = "";
                                toaster.success({ description: $t("finance.member-added") });
                            }
                        }}
                >
                    <h3 class="text-sm font-bold">{$t("finance.add-person")}</h3>
                    <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <select class="select sm:w-56" name="member" bind:value={addMemberSelection}>
                            <option value="">{$t("finance.add-member-select")}</option>
                            {#if addableUsers.length > 0}
                                <optgroup label={$t("finance.registered-members")}>
                                    {#each addableUsers as candidate (candidate.id)}
                                        <option value={`user:${candidate.id}`}>{candidate.name}</option>
                                    {/each}
                                </optgroup>
                            {/if}
                            {#if addableWishlists.length > 0}
                                <optgroup label={$t("finance.people-from-wishlists")}>
                                    {#each addableWishlists as wishlist (wishlist.id)}
                                        <option value={`list:${wishlist.id}`}>{wishlist.name}</option>
                                    {/each}
                                </optgroup>
                            {/if}
                        </select>
                        <span class="subtext shrink-0">{$t("finance.or")}</span>
                        <input
                            class="input sm:w-56"
                            type="text"
                            name="name"
                            maxlength="120"
                            bind:value={addMemberName}
                            placeholder={$t("finance.person-name-placeholder")}
                        />
                        <button class="preset-filled-primary-500 btn" type="submit">
                            <iconify-icon icon="ion:add"></iconify-icon>
                            <span>{$t("finance.add-person")}</span>
                        </button>
                    </div>
                    <p class="subtext">{$t("finance.add-member-hint")}</p>
                </form>
            {/if}
        {/if}
    </section>

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <h2 class="text-lg font-bold">{$t("finance.summary")}</h2>
        <div class="overflow-x-auto">
            <table class="table">
                <thead>
                    <tr>
                        <th>{$t("finance.members")}</th>
                        <th class="text-right">{$t("finance.percentage-total")}</th>
                        <th class="text-right">{$t("finance.share")}</th>
                        <th class="text-right">{$t("finance.paid")}</th>
                        <th class="text-right">{$t("finance.balance")}</th>
                    </tr>
                </thead>
                <tbody>
                    {#each data.summary.members as member (member.id)}
                        <tr>
                            <td>
                                <div class="flex items-center gap-2">
                                    <Avatar class="size-8 shrink-0" user={member} />
                                    <span class="truncate">{member.name}</span>
                                </div>
                            </td>
                            <td class="text-right">{member.percentage}%</td>
                            <td class="text-right">{formatAmount(member.share)}</td>
                            <td class="text-right">{formatAmount(member.paid)}</td>
                            <td
                                class="text-right font-bold {member.balance > 0
                                    ? 'text-success-500'
                                    : member.balance < 0
                                      ? 'text-error-500'
                                      : ''}"
                            >
                                {formatAmount(member.balance)}
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        <p class="subtext">{$t("finance.balance-explainer")}</p>
    </section>

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <h2 class="text-lg font-bold">{$t("finance.reimbursements")}</h2>
        {#if data.summary.reimbursements.length === 0}
            <p class="text-success-500 flex items-center gap-2">
                <iconify-icon icon="ion:checkmark-circle"></iconify-icon>
                <span>{$t("finance.no-reimbursements")}</span>
            </p>
        {:else}
            <ul class="flex flex-col gap-2">
                {#each data.summary.reimbursements as reimbursement, index (index)}
                    <li class="flex items-center gap-2">
                        <iconify-icon class="text-primary-500" icon="ion:arrow-forward"></iconify-icon>
                        <span>
                            {$t("finance.reimbursement-line", {
                                values: { from: nameOf(reimbursement.fromKey), to: nameOf(reimbursement.toKey) }
                            })}
                        </span>
                        <span class="font-bold">{formatAmount(reimbursement.amount)}</span>
                    </li>
                {/each}
            </ul>
        {/if}
    </section>
</div>

<svelte:head>
    <title>{data.list.name}</title>
</svelte:head>
