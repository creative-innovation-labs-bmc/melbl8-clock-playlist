# Melbourne gallery clock installation brief

## Creative brief

Create web-based clocks for the Melbourne Level 8 gallery wall in Docklands. Each clock should work as a standalone installation and as one piece in the MELBL8 rotation. Give each concept a distinct visual or motion idea driven by real time. The time should be legible at a glance, and the wide canvas should be part of the composition.

## Installation requirements

| Area | Requirement |
| --- | --- |
| Native stage | Compose on a fixed **3840 × 804 px** stage. Keep the artwork centred and inside the frame at native size. |
| Signage playback | Run in **Enplug on NVIDIA Shield** as a web page. Start automatically and require zero input from viewers. |
| Mobile preview | Automatically fit and centre the entire stage in the available viewport, retaining its proportions. Check portrait and landscape. |
| Time | Use Melbourne as the primary time reference with `Australia/Melbourne` so daylight saving is handled independently of the device's time zone setting. Read the current clock time on each tick and resync on resume so a delayed callback cannot cause drift. Use an explicit time zone for each secondary city. |
| Typography | Use **PT Serif** for serif type and **Open Sans** for sans-serif type. For new builds, keep approved font files and their licence notices in the clock repository and include fallback fonts. |
| Palette | Use the established Aurecon colours where they fit the concept. Green `#89C925`, grey `#373A36`, near-black `#1C1B1C`, secondary grey `#4E5859` and white `#FFFFFF` are the starting palette. |
| Production URL | Provide a standard GitHub Pages URL on `https://creative-innovation-labs-bmc.github.io/` that works without debug parameters. It must also run inside the existing playlist player's sandboxed iframe, which grants `allow-scripts` only. |

## Playback and performance

- Start with vanilla HTML, CSS and JavaScript. Use Canvas 2D when it serves the design. Avoid heavy frameworks and effects that could strain the player. Use WebGL only if the exact build is proven on the signage hardware.
- Update the visible time at the resolution the design needs. For a seconds display, start with one update per second and animate the elements that change. Keep ongoing animation bounded and test it on the Shield. The existing Particle Clock uses a 30 fps cap with pixel density 1. Those are settings from that build.
- Keep live feeds optional. For weather or other context, verify the source and use a sensible refresh interval. The clock must keep running when a feed times out or the network drops after load. Verify fonts and data requests inside the playlist frame, where origin-bound features can behave differently from a direct browser visit.
- Make the time readable soon after loading. The checked-in playlist defaults to 60 seconds per clock and currently uses 40, 60 and 80 second slots. Treat those as rotation settings and make sure entrances fit the assigned slot.
- Follow the existing clock pages' search indexing conventions. Serve only public-safe content on public GitHub Pages. Search directives do not restrict access to a URL.

## QC before adding a clock to rotation

- Check the native 3840 × 804 stage and a real phone in portrait and landscape. Verify alignment, edge clearance, legibility and the normal production URL.
- Confirm the displayed time against Melbourne, including minute, hour and date changes. Check daylight saving behaviour and any secondary time zones. Verify that hands, markers and other time-driven graphics agree with the displayed time.
- Run the published build on Enplug and NVIDIA Shield through multiple rotation cycles. Check cold load, first readable time, animation playback, transitions away and back, and recovery after a network interruption. Verify any optional data feed both with and without a response.
- Share the production URL with the QC results and note any hardware checks still outstanding.

## References

- [Playlist player and accepted URLs](../README.md)
- [Current rotation settings](../playlist.json)
- [Daylight Clock](https://github.com/creative-innovation-labs-bmc/Melbl8-Clock11-Daylight-PT-Serif-Open-Sans)
- [Particle Clock Shield build](https://github.com/creative-innovation-labs-bmc/melbl8-clock01-shield-PT-Serif-Open-Sans)
- [Sliding Numbers](https://github.com/creative-innovation-labs-bmc/Melbl8-Clock07-Sliding-Numbers-PT-Serif-Open-Sans)
