# Kumori product context

<!-- impeccable:product-schema 1 -->

## Platform

web

## Product Purpose

Kumori is a self-hostable platform for streaming containerized apps, games, and physical desktops to a browser. The repository's root README describes the target architecture; migration from predecessor repositories is in progress.

## Users

People connect to apps, games, and computers through the streaming client and front desk. Administrators deploy and manage the supporting infrastructure. More specific audience priorities remain open.

## Capabilities and Constraints

- The streaming client receives video and audio over WebRTC and sends user input.
- The front desk authenticates users, authorizes resources and sessions, and coordinates signaling and workloads.
- A future landing page shares the same design system; its content and implementation are not part of this task.
- Preview sessions, host names, and resource values are illustrative, not live service data.

## Brand Commitments

- The shared design system covers the streaming client, front desk, and future landing page, as confirmed by the user.
- Neutral gray page backgrounds, inspired by clouds and the name Kumori. The selected palette uses Fjord blue for identity, actions, and bold resource selection. The character-inspired palette requirement is suspended.
- An optional dark variant shares the same identity and component system; light remains the default.
- Modern, readable sans serif body type with restrained, rounded, puffy sans serif headings.
- Cirrus is the selected system. Use Fredoka headings, Manrope body/controls, and the Cumulus DynaPuff font only for the Kumori wordmark.
- Keep this design-system work inside `web/aesthetics`, apart from required root work tracking.

## Evidence on Hand

- `../../README.md`: product architecture and module responsibilities.
- The user's brief and scope confirmation: visual constraints and shared surfaces.
- The user selected Cirrus, the DynaPuff wordmark, and the combined color treatment with neutral backgrounds and blue primary buttons. The user selected the Fold cloud symbol with its curved negative-space cut, keeping the DynaPuff wordmark. No character artwork was supplied.
