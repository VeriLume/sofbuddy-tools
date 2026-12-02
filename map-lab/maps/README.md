# Finished maps

Move a map here when it passes the release gate in
[`../reference/testing.md`](../reference/testing.md). Keep the source, build,
brief, review, previews and a short README together.

```
maps/myctf1/
  myctf1.map
  myctf1.bsp
  myctf1.wrs            # optional
  brief.md
  review.md
  preview-3d.png
  preview-top.png
  README.md
  SOURCE.txt            # only if non-stock assets are included
```

The top-level README for each map should include:

- name, mode, size category, target player count
- compile line / compiler mode
- dependencies (stock assets only, ideally)
- bot routes yes/no
- known issues
- author and license/permission for any custom content

Do not put scratch experiments here. Use `work/`.
