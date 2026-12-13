<script lang="ts">
    import type { PageProps } from "./$types";
    import { page } from "$app/state";
    import { getFormatter } from "$lib/i18n";
    import { toaster } from "$lib/components/toaster";
    import Avatar from "$lib/components/Avatar.svelte";

    const { data }: PageProps = $props();
    const t = getFormatter();

    // svelte-ignore state_referenced_locally
    const { currentUser, members } = data;

    let name = $state("");
    // svelte-ignore state_referenced_locally
    let currency = $state(data.defaultCurrency);
    // svelte-ignore state_referenced_locally
    let selected = $state(Object.fromEntries(members.map((member) => [member.id, member.id === currentUser.id])));
    let percentages = $state<Record<string, number>>({ [currentUser.id]: 100 });

    // User whose claimed/purchased items are imported into the new list ("" means none).
    let importUserId = $state("");
    // Tracks whether the name was typed manually, so we stop auto-filling it from the import user.
    let nameTouched = $state(false);

    const selectedMembers = $derived(members.filter((member) => selected[member.id]));
    const total = $derived(
        Math.round(selectedMembers.reduce((accum, member) => accum + (Number(percentages[member.id]) || 0), 0) * 100) /
            100
    );

    const splitEvenly = (count: number): number[] => {
        if (count <= 0) return [];
        const base = Math.floor((100 / count) * 100) / 100;
        const shares = new Array<number>(count).fill(base);
        const remainder = Math.round((100 - base * count) * 100) / 100;
        shares[count - 1] = Math.round((shares[count - 1] + remainder) * 100) / 100;
        return shares;
    };

    const recompute = () => {
        const ids = members.filter((member) => selected[member.id]).map((member) => member.id);
        const shares = splitEvenly(ids.length);
        percentages = Object.fromEntries(ids.map((id, index) => [id, shares[index]]));
    };

    const toggle = (id: string, isSelected: boolean) => {
        selected[id] = isSelected;
        recompute();
    };

    // When the import user changes (and the name was not typed manually), suggest their name.
    const handleImportUserChange = () => {
        if (nameTouched) return;
        name = members.find((member) => member.id === importUserId)?.name ?? "";
    };

    const isValid = $derived(name.trim().length > 0 && selectedMembers.length > 0 && Math.abs(total - 100) <= 0.001);

    $effect(() => {
        if (page.form && !page.form.success && page.form.error) {
            toaster.error({ description: page.form.error });
        }
    });
</script>

<form method="POST" action="?/persist" class="flex flex-col gap-6">
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <label class="label" for="name">
            <span>{$t("finance.name")}</span>
            <input
                id="name"
                name="name"
                class="input"
                type="text"
                required
                maxlength="120"
                bind:value={name}
                oninput={() => (nameTouched = true)}
                placeholder={$t("finance.name-placeholder")}
            />
        </label>

        <label class="label" for="currency">
            <span>{$t("finance.currency")}</span>
            <select id="currency" name="currency" class="select" bind:value={currency}>
                {#each Intl.supportedValuesOf("currency") as code (code)}
                    <option value={code}>{code}</option>
                {/each}
            </select>
        </label>

        <label class="label md:col-span-2" for="importUserId">
            <span>{$t("finance.import-user")}</span>
            <select
                id="importUserId"
                name="importUserId"
                class="select"
                bind:value={importUserId}
                onchange={handleImportUserChange}
            >
                <option value="">{$t("finance.import-none")}</option>
                {#each members as member (member.id)}
                    <option value={member.id}>{member.name}</option>
                {/each}
            </select>
            <span class="subtext">{$t("finance.import-user-hint")}</span>
        </label>
    </div>

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <h2 class="text-lg font-bold">{$t("finance.select-members")}</h2>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {#each members as member (member.id)}
                <label class="flex items-center gap-3">
                    <input
                        class="checkbox"
                        type="checkbox"
                        checked={selected[member.id]}
                        disabled={member.id === currentUser.id}
                        onchange={(event) => toggle(member.id, event.currentTarget.checked)}
                    />
                    <Avatar class="size-8" user={member} />
                    <span class="grow truncate">
                        {member.name}
                        {#if member.id === currentUser.id}
                            <span class="badge preset-tonal-primary ml-1">{$t("finance.you")}</span>
                        {/if}
                    </span>
                </label>
            {/each}
        </div>
    </section>

    {#if selectedMembers.length > 0}
        <section
            class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring"
        >
            <h2 class="text-lg font-bold">{$t("finance.percentages")}</h2>
            <div class="flex flex-col gap-3">
                {#each selectedMembers as member (member.id)}
                    <div class="flex items-center gap-3">
                        <Avatar class="size-9 shrink-0" user={member} />
                        <span class="grow truncate">{member.name}</span>
                        <div class="input-group w-28">
                            <input
                                class="ig-input text-right"
                                type="number"
                                min="0"
                                max="100"
                                step="0.01"
                                name={`percentage:${member.id}`}
                                bind:value={percentages[member.id]}
                            />
                            <span class="ig-cell preset-tonal">%</span>
                        </div>
                    </div>
                {/each}
            </div>
            <div
                class="flex justify-end text-sm font-bold {Math.abs(total - 100) <= 0.001
                    ? 'text-success-500'
                    : 'text-error-500'}"
            >
                {$t("finance.percentage-total")}: {total}%
            </div>
            {#if Math.abs(total - 100) > 0.001}
                <p class="text-error-500 text-sm">{$t("finance.percentages-must-equal-100")}</p>
            {/if}
        </section>
    {/if}

    <div class="flex justify-end">
        <button class="preset-filled-primary-500 btn" type="submit" disabled={!isValid}>
            <iconify-icon icon="ion:checkmark"></iconify-icon>
            <span>{$t("general.create")}</span>
        </button>
    </div>
</form>

<svelte:head>
    <title>{$t("finance.create-list")}</title>
</svelte:head>
