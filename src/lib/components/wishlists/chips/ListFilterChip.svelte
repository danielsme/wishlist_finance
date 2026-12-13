<script lang="ts">
    import BaseChip from "./BaseChip.svelte";
    import { defaultLang, getFormatter, getLocale } from "$lib/i18n";
    import type { ClassValue } from "svelte/elements";

    interface FilterItem {
        id: string;
        name: string;
    }

    interface Props {
        items: FilterItem[];
        searchParam?: string;
        label?: string;
        prefix?: string;
        class?: ClassValue;
    }

    const props: Props = $props();
    const t = getFormatter();
    const locale = getLocale();

    const items = $state(props.items);

    const label = $derived(props.label ?? $t("wishes.filter"));
    const prefix = $derived(props.prefix ?? "ion:people");
    const searchParam = $derived(props.searchParam ?? "users");
    const defaultOption: Option = {
        value: "",
        displayValue: $t("general.all")
    };
    const options: Option[] = [defaultOption, ...getUniqueItems(items)];

    function getUniqueItems(items: FilterItem[]) {
        const uniqueIds = new Set<string>();
        return items
            .filter((item) => {
                const unique = !uniqueIds.has(item.id);
                if (unique) uniqueIds.add(item.id);
                return unique;
            })
            .map((item) => ({ value: item.id, displayValue: item.name }) as Option)
            .toSorted((a, b) => a.displayValue.localeCompare(b.displayValue, locale || defaultLang.code));
    }
</script>

<BaseChip
    class={props.class}
    {defaultOption}
    {label}
    multiselect
    {options}
    {prefix}
    {searchParam}
    testId="list-filter"
/>
