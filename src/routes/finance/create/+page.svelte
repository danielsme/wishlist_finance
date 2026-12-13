<script lang="ts">
    import type { PageProps } from "./$types";
    import { page } from "$app/state";
    import { getFormatter } from "$lib/i18n";
    import { toaster } from "$lib/components/toaster";
    import Avatar from "$lib/components/Avatar.svelte";

    const { data }: PageProps = $props();
    const t = getFormatter();

    // svelte-ignore state_referenced_locally
    const { currentUser, members, wishlists } = data;

    let name = $state("");
    // svelte-ignore state_referenced_locally
    let currency = $state(data.defaultCurrency);

    // Registered group members taking part in the list, keyed by user id.
    // svelte-ignore state_referenced_locally
    let selectedUsers = $state<Record<string, boolean>>(
        Object.fromEntries(members.map((member) => [member.id, member.id === currentUser.id]))
    );
    // Wishlists taking part in the list, keyed by list id. A wishlist represents a non-registered person.
    let selectedWishlists = $state<Record<string, boolean>>({});
    // People typed by hand. Each entry has a stable key so its percentage survives re-renders.
    let manualPeople = $state<{ key: string; name: string }[]>([]);

    // Percentages keyed by participant key (see `keyForUser`/`keyForWishlist`/manual keys).
    // svelte-ignore state_referenced_locally
    let percentages = $state<Record<string, number>>({ [`user:${currentUser.id}`]: 100 });

    // Wishlist whose claimed/purchased items are imported into the new list ("" means none).
    let importListId = $state("");
    // Tracks whether the name was typed manually, so we stop auto-filling it from the import wishlist.
    let nameTouched = $state(false);

    const keyForUser = (id: string) => `user:${id}`;
    const keyForWishlist = (id: string) => `list:${id}`;

    const selectedParticipants = $derived([
        ...members
            .filter((member) => selectedUsers[member.id])
            .map((member) => ({
                key: keyForUser(member.id),
                type: "user" as const,
                value: member.id,
                label: member.name,
                user: member
            })),
        ...wishlists
            .filter((wishlist) => selectedWishlists[wishlist.id])
            .map((wishlist) => ({
                key: keyForWishlist(wishlist.id),
                type: "list" as const,
                value: wishlist.id,
                label: wishlist.name
            })),
        ...manualPeople.map((person) => ({
            key: person.key,
            type: "name" as const,
            value: person.name,
            label: person.name
        }))
    ]);

    const total = $derived(
        Math.round(
            selectedParticipants.reduce(
                (accum, participant) => accum + (Number(percentages[participant.key]) || 0),
                0
            ) * 100
        ) / 100
    );

    const splitEvenly = (count: number): number[] => {
        if (count <= 0) return [];
        const base = Math.floor((100 / count) * 100) / 100;
        const shares = new Array<number>(count).fill(base);
        const remainder = Math.round((100 - base * count) * 100) / 100;
        shares[count - 1] = Math.round((shares[count - 1] + remainder) * 100) / 100;
        return shares;
    };

    // Splits the total evenly across the currently selected participants. Reads the raw state so the
    // percentages are recomputed with the selection that just changed.
    const redistribute = () => {
        const keys = [
            ...members.filter((member) => selectedUsers[member.id]).map((member) => keyForUser(member.id)),
            ...wishlists
                .filter((wishlist) => selectedWishlists[wishlist.id])
                .map((wishlist) => keyForWishlist(wishlist.id)),
            ...manualPeople.map((person) => person.key)
        ];
        const shares = splitEvenly(keys.length);
        percentages = Object.fromEntries(keys.map((key, index) => [key, shares[index]]));
    };

    const toggleUser = (id: string, checked: boolean) => {
        selectedUsers[id] = checked;
        redistribute();
    };

    const toggleWishlist = (id: string, checked: boolean) => {
        selectedWishlists[id] = checked;
        redistribute();
    };

    const addPerson = () => {
        manualPeople = [...manualPeople, { key: `name:${crypto.randomUUID()}`, name: "" }];
        redistribute();
    };

    const removePerson = (key: string) => {
        manualPeople = manualPeople.filter((person) => person.key !== key);
        redistribute();
    };

    // When the import wishlist changes (and the name was not typed manually), suggest its name.
    const handleImportListChange = () => {
        if (nameTouched) return;
        name = wishlists.find((wishlist) => wishlist.id === importListId)?.name ?? "";
    };

    const manualNamesValid = $derived(
        selectedParticipants
            .filter((participant) => participant.type === "name")
            .every((participant) => participant.value.trim() !== "")
    );
    const isValid = $derived(
        name.trim().length > 0 && selectedParticipants.length > 0 && manualNamesValid && Math.abs(total - 100) <= 0.001
    );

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

        <label class="label md:col-span-2" for="importListId">
            <span>{$t("finance.import-list")}</span>
            <select
                id="importListId"
                name="importListId"
                class="select"
                bind:value={importListId}
                onchange={handleImportListChange}
            >
                <option value="">{$t("finance.import-none")}</option>
                {#each wishlists as wishlist (wishlist.id)}
                    <option value={wishlist.id}>{wishlist.name}</option>
                {/each}
            </select>
            <span class="subtext">{$t("finance.import-list-hint")}</span>
        </label>
    </div>

    <section class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring">
        <h2 class="text-lg font-bold">{$t("finance.select-members")}</h2>

        <div class="flex flex-col gap-2">
            <h3 class="text-sm font-bold">{$t("finance.registered-members")}</h3>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {#each members as member (member.id)}
                    <label class="flex items-center gap-3">
                        <input
                            class="checkbox"
                            type="checkbox"
                            checked={selectedUsers[member.id]}
                            disabled={member.id === currentUser.id}
                            onchange={(event) => toggleUser(member.id, event.currentTarget.checked)}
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
        </div>

        <div class="flex flex-col gap-2">
            <h3 class="text-sm font-bold">{$t("finance.people-from-wishlists")}</h3>
            {#if wishlists.length > 0}
                <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {#each wishlists as wishlist (wishlist.id)}
                        <label class="flex items-center gap-3">
                            <input
                                class="checkbox"
                                type="checkbox"
                                checked={selectedWishlists[wishlist.id]}
                                onchange={(event) => toggleWishlist(wishlist.id, event.currentTarget.checked)}
                            />
                            <iconify-icon
                                class="preset-tonal-primary flex size-8 shrink-0 items-center justify-center rounded-full"
                                icon="ion:list"
                            ></iconify-icon>
                            <span class="grow truncate">{wishlist.name}</span>
                        </label>
                    {/each}
                </div>
            {:else}
                <p class="subtext">{$t("finance.no-wishlists")}</p>
            {/if}
        </div>

        <div class="flex flex-col gap-2">
            <h3 class="text-sm font-bold">{$t("finance.other-people")}</h3>
            {#each manualPeople as person (person.key)}
                <div class="flex items-center gap-3">
                    <iconify-icon
                        class="preset-tonal-primary flex size-8 shrink-0 items-center justify-center rounded-full"
                        icon="ion:person"
                    ></iconify-icon>
                    <input
                        class="input grow"
                        type="text"
                        maxlength="120"
                        bind:value={person.name}
                        placeholder={$t("finance.person-name-placeholder")}
                    />
                    <button
                        class="btn preset-tonal-error"
                        type="button"
                        onclick={() => removePerson(person.key)}
                        title={$t("finance.remove")}
                    >
                        <iconify-icon icon="ion:trash"></iconify-icon>
                    </button>
                </div>
            {/each}
            <div>
                <button class="btn preset-tonal-primary" type="button" onclick={addPerson}>
                    <iconify-icon icon="ion:add"></iconify-icon>
                    <span>{$t("finance.add-person")}</span>
                </button>
            </div>
        </div>
    </section>

    {#if selectedParticipants.length > 0}
        <section
            class="card preset-filled-surface-100-900 inset-ring-surface-200-800 flex flex-col gap-4 p-4 inset-ring"
        >
            <h2 class="text-lg font-bold">{$t("finance.percentages")}</h2>
            <div class="flex flex-col gap-3">
                {#each selectedParticipants as participant (participant.key)}
                    <div class="flex items-center gap-3">
                        {#if participant.type === "user" && participant.user}
                            <Avatar class="size-9 shrink-0" user={participant.user} />
                        {:else}
                            <iconify-icon
                                class="preset-tonal-primary flex size-9 shrink-0 items-center justify-center rounded-full"
                                icon={participant.type === "list" ? "ion:list" : "ion:person"}
                            ></iconify-icon>
                        {/if}
                        <span class="grow truncate">{participant.label || $t("finance.person-name-placeholder")}</span>
                        <input type="hidden" name={`memberType:${participant.key}`} value={participant.type} />
                        <input type="hidden" name={`memberValue:${participant.key}`} value={participant.value} />
                        <div class="input-group w-28">
                            <input
                                class="ig-input text-right"
                                type="number"
                                min="0"
                                max="100"
                                step="0.01"
                                name={`memberPercentage:${participant.key}`}
                                bind:value={percentages[participant.key]}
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
