# References and optional dependencies

This Skill and its small adapter are original musubix7 work under the adjacent
MIT LICENSE. No third-party implementation, prompts, corpus, model, dictionary,
or Python package is bundled in npm or the standalone Skill.

Design reference: [nahisaho/kotonoha](https://github.com/nahisaho/kotonoha/tree/eb5be6712a1b67687af16ea209e0a961f1e07cfe)
(MIT), specifically japanese-prose and tech-writer. We adopt contextual review,
separation of required fixes from optional style suggestions, and preservation
of technical/semantic invariants, not its implementation, scoring or rule engine.

Explicit optional setup installs independently licensed packages:

| Component | Version selected | Terms / upstream |
|---|---|---|
| GiNZA | 5.3.1 | MIT, [official project](https://github.com/megagonlabs/ginza/blob/5f8403f1c370a2d2bbe35a1828e12fdefbe3f56d/LICENSE) |
| ja-ginza model | 5.3.0 | MIT, [official documentation](https://megagonlabs.github.io/ginza/#ライセンス) |
| spaCy | 3.8.18 | MIT, [upstream](https://github.com/explosion/spaCy/blob/master/LICENSE) |
| markdown-it-py | 4.0.0 | MIT, [upstream](https://github.com/executablebooks/markdown-it-py/blob/master/LICENSE) |

Transitive dependencies retain their own licenses, including SudachiPy
(Apache-2.0) and SudachiDict-core (Apache-2.0 plus dictionary data notices).
Review the installed distributions' license/NOTICE files; this table does not
relicense them or replace their notices. The optional model/dictionary is not
small enough to vendor here. Do not redistribute an assembled Python environment
or model on the assumption that musubix7's MIT notice covers all of its contents.
