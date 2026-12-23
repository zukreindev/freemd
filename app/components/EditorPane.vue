<template>
    <div ref="host" class="editor-pane" />
</template>

<script setup lang="ts">
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorView, keymap } from '@codemirror/view';
import { markdownLanguage } from '~/editor/blocks';
import { inlineMarks, links } from '~/editor/inline';
import { hangingMarks } from '~/editor/marks';
import { tables } from '~/editor/table';
import { taskBoxes } from '~/editor/tasks';

const SAMPLE = `---
tarih: 2026-12-23
---

# Ekşi maya ekmeği

Hamurun işi çoğunlukla **beklemek**. Senin payın yarım saat, gerisi un, su ve *zaman*. Fırını ~~200~~ \`250 °C\` yap, gerisi [tarifte](https://tr.wikipedia.org/wiki/Ekmek).

## Malzeme

| Malzeme         | Gram | Oran |
| --------------- | ---: | ---: |
| Ekmeklik un     |  450 |  %90 |
| Tam buğday unu  |   50 |  %10 |
| **Su**          |  360 |  %72 |

### Akşam

- [x] Mayayı besle, iki katına çıkmasını bekle
- [ ] Mayayı ve tuzu ekle, yarım saat arayla dört kez katla

1. Döküm tencereyi fırında 250 dereceye ısıt
2. Kapaklı 20, kapaksız 25 dakika pişir

- Hamuru şekillendirip sepete al, üstünü nemli bir bezle ört ve buzdolabında en az sekiz, en çok on altı saat beklet
    - Sepeti pirinç unuyla unla
        - Pirinç unu hamura yapışmaz

> Kesmeden önce bir saat bekle.
> En zor kısmı bu.

> - Alıntı içinde madde
>
> - İkinci madde

\`\`\`rust
fn kaydet(yol: &Path, metin: &str) -> io::Result<()> {
    // Önce geçici dosyaya yaz, sonra yerine taşı. Yarıda kalırsa asıl dosya olduğu gibi kalır.
    let gecici = yol.with_extension("tmp");
    fs::write(&gecici, metin)?;
    fs::rename(gecici, yol)
}
\`\`\`

- Madde içinde kod

    \`\`\`sh
    ls
    \`\`\`

Altı çizili başlık
---

---

Son paragraf.
`;

const host = useTemplateRef('host');

let view: EditorView;

onMounted(() => {
    view = new EditorView({
        parent: host.value!,
        doc: SAMPLE,
        extensions: [
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            EditorView.lineWrapping,
            markdownLanguage,
            hangingMarks,
            inlineMarks,
            tables,
            taskBoxes,
            links((url) => window.open(url)),
        ],
    });
});

onBeforeUnmount(() => view.destroy());
</script>

<style scoped>
.editor-pane {
    height: 100vh;
}
</style>
