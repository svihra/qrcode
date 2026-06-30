#!/usr/bin/env python3
"""Generate the gettext template and Nextcloud catalogs from translations.json.

One source of truth: translationfiles/translations.json maps each English source
string to its six target-language translations. This emits:

    translationfiles/templates/qrcode.pot   (gettext template, English msgids)
    l10n/<lang>.js                           (OC.L10N.register)
    l10n/<lang>.json                         ({"translations":…,"pluralForm":…})

Machine-origin translations are marked #, fuzzy in the .pot is not applicable
(that template carries no translations); the per-language .po flag lives in the
Transifex round-trip, so we annotate the .pot header instead and keep the JS/JSON
catalogs as the deployable artefacts.
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

PLURAL_FORMS = {
    "de": "nplurals=2; plural=(n != 1);",
    "fr": "nplurals=2; plural=(n > 1);",
    "es": "nplurals=2; plural=(n != 1);",
    "sk": "nplurals=4; plural=(n % 1 == 0 && n == 1 ? 0 : n % 1 == 0 && n >= 2 && n <= 4 ? 1 : n % 1 != 0 ? 2 : 3);",
    "cs": "nplurals=4; plural=(n == 1 && n % 1 == 0 ? 0 : n >= 2 && n <= 4 && n % 1 == 0 ? 1 : n % 1 != 0 ? 2 : 3);",
    "pl": "nplurals=4; plural=(n == 1 ? 0 : (n % 10 >= 2 && n % 10 <= 4) && (n % 100 < 12 || n % 100 > 14) ? 1 : n != 1 && (n % 10 >= 0 && n % 10 <= 1) || (n % 10 >= 5 && n % 10 <= 9) || (n % 100 >= 12 && n % 100 <= 14) ? 2 : 3);",
}

LANGS = ["de", "fr", "es", "sk", "cs", "pl"]


def po_escape(text):
    return text.replace("\\", "\\\\").replace('"', '\\"')


def load():
    with open(os.path.join(HERE, "translations.json"), encoding="utf-8") as handle:
        return json.load(handle)


def write_pot(strings):
    lines = [
        'msgid ""',
        'msgstr ""',
        '"Project-Id-Version: QR Code\\n"',
        '"Report-Msgid-Bugs-To: \\n"',
        '"Content-Type: text/plain; charset=UTF-8\\n"',
        '"Content-Transfer-Encoding: 8bit\\n"',
        '"Plural-Forms: nplurals=INTEGER; plural=EXPRESSION;\\n"',
        "",
    ]
    for source in strings:
        lines.append(f'msgid "{po_escape(source)}"')
        lines.append('msgstr ""')
        lines.append("")
    out = os.path.join(HERE, "templates", "qrcode.pot")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")


def write_js(lang, mapping):
    pairs = ",\n".join(
        f'    "{po_escape(src)}" : "{po_escape(dst)}"' for src, dst in mapping.items()
    )
    body = (
        'OC.L10N.register(\n'
        '    "qrcode",\n'
        '    {\n'
        f'{pairs}\n'
        '    },\n'
        f'    "{PLURAL_FORMS[lang]}"\n'
        ');\n'
    )
    with open(os.path.join(ROOT, "l10n", f"{lang}.js"), "w", encoding="utf-8") as handle:
        handle.write(body)


def write_json(lang, mapping):
    payload = {"translations": mapping, "pluralForm": PLURAL_FORMS[lang]}
    with open(os.path.join(ROOT, "l10n", f"{lang}.json"), "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=4)
        handle.write("\n")


def main():
    data = load()
    sources = list(data.keys())
    write_pot(sources)
    for lang in LANGS:
        mapping = {src: trans[lang] for src, trans in data.items()}
        write_js(lang, mapping)
        write_json(lang, mapping)
    print(f"sources={len(sources)} langs={len(LANGS)}")


if __name__ == "__main__":
    main()
