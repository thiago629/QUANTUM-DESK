# Cómo crear tu propia skill compatible

Una skill es un repositorio público de GitHub con una o más carpetas que contienen un `SKILL.md`:

```
mi-skill/
  mi-analista/
    SKILL.md
```

```markdown
---
name: mi-analista
description: Qué hace y cuándo usarla, en una o dos frases.
---
Instrucciones para Claude.
```

1. Publica el repositorio.
2. En Hub de Skills pega `https://github.com/usuario/mi-skill` y pulsa *Clonar o actualizar*.

La app lee el `SKILL.md` y lo muestra. **No ejecuta código de terceros.** Para usar la skill en Claude Code, copia su carpeta a `~/.claude/skills/`.

## Compartir una estrategia
Laboratorio Quant → Exportar crea un `.qstrat` con el código y su huella SHA-256. La huella detecta archivos dañados o alterados, pero no acredita al autor. Al importarla hay que pasar un backtest antes de desplegarla.
