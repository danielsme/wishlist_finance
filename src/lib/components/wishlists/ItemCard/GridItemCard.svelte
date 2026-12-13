<script lang="ts">
    import type { InternalItemCardProps } from "./ItemCard.svelte";
    import ItemNameHeader from "./components/ItemNameHeader.svelte";
    import ItemAttributes from "./components/ItemAttributes.svelte";
    import ItemFooter from "./components/ItemFooter.svelte";
    import ItemImage from "./components/ItemImage.svelte";

    const { defaultImage: _defaultImage, ...props }: InternalItemCardProps = $props();
</script>

<div class="flex h-full flex-col">
    <!-- Square image, centered and not cropped -->
    <div class="flex justify-center pt-2">
        <ItemImage class="aspect-square w-full max-w-32 rounded object-contain" item={props.item}>
            {#snippet defaultImage(t)}
                {@render _defaultImage(t, "aspect-square w-full max-w-32 rounded")}
            {/snippet}
        </ItemImage>
    </div>

    <!-- Title below image -->
    <ItemNameHeader {...props} />

    <!-- Content area with consistent padding -->
    <div class="flex flex-1 flex-col space-y-0.5 px-2 pt-1 pb-2 text-sm">
        <ItemAttributes {...props} />
    </div>

    <ItemFooter {...props} />
</div>
