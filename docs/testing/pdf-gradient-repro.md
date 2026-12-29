# PDF gradient reproduction for issue 620

On macOS, open this file in Bokuchi and export it as PDF. For the slide export, open [the Marp reproduction deck](pdf-gradient-repro-marp.md) with Marp enabled. Save PDFs from the base branch and the fix branch for both documents.

The blue area should fade to reveal the striped background. The fade should span the whole box on an A4 page and on a slide.

<div style="padding: 12px; background: repeating-linear-gradient(90deg, #f4db9f 0px 16px, #fff 16px 32px);">
  <div style="height: 72px; background: linear-gradient(to right, #2671cb, transparent);"></div>
</div>

The rotated shape should retain its diagonal fade, including at its corners.

<div style="width: 180px; height: 50px; margin: 16px 0; border: 4px solid #999; transform: rotate(-3deg); background: linear-gradient(to bottom right, rgba(180, 0, 90, 0.9), transparent);"></div>

Use these two rows as controls. The custom-size dot pattern should stay tiled. The opaque gradient should keep its original CSS.

<div style="height: 42px; background-image: radial-gradient(circle, #2671cb 25%, transparent 30%); background-size: 14px 14px;"></div>
<div style="height: 42px; background: linear-gradient(to right, #2671cb, #dc7459);"></div>

To isolate JPEG recompression on macOS, repeat the exports with the call to `compress_pdf_images` in `src-tauri/src/pdf_export.rs` temporarily disabled. Compare the same areas in the native PDF and in the recompressed PDF.
