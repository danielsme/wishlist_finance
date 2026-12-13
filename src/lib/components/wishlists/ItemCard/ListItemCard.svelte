<script lang="ts">
    import type { InternalItemCardProps } from "./ItemCard.svelte";
    import type { MessageFormatter } from "$lib/server/i18n";
    import ItemNameHeader from "./components/ItemNameHeader.svelte";
    import ItemAttributes from "./components/ItemAttributes.svelte";
    import ItemFooter from "./components/ItemFooter.svelte";
    import ItemImage from "./components/ItemImage.svelte";

    const { defaultImage: _defaultImage, ...props }: InternalItemCardProps = $props();
</script>

<ItemNameHeader {...props} />

<div class="flex flex-row gap-x-2 px-2 pt-1 pb-2 text-sm print:pt-1">
    <ItemImage class="aspect-square size-16 rounded object-contain md:size-24" {...props} shrinkBadge>
        {#snippet defaultImage(t: MessageFormatter)}
            {@render _defaultImage(t, "aspect-square size-16 rounded md:size-24")}
        {/snippet}
    </ItemImage>

    <div class="flex flex-col">
        <ItemAttributes {...props} />
    </div>
</div>

<!-- Footer with buttons -->
<ItemFooter {...props} />
