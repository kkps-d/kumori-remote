# kumori-remote - Stream containerized apps/games or computers to a web based interface

`kumori-remote` is a self-hostable platform that can be set up to stream containerized apps and games, or entire desktops from physical containers (Ubuntu Gnome and Windows currently supported).

This project consists of multiple modules, which can be deployed in a variety of configurations, which are documented in [docs/Configurations.md]().

Below is an overview of the mulitple modules this repository has. Each module has their own README.md containing build, deployment and  development environment setup instructions. 

## 1. `streamer-agent`
A Rust application that handles video capture, encoding and streaming to the client and input from the client via WebRTC. Can be installed to containers, or to Ubuntu Gnome and Windows hosts.

## 2. `web-stream-client`
A React client that connects to the `streamer-agent` over WebRTC 

## 3. `node-agent`
A Go

## 4. `container-manager`
A Go

## 5. `access-manager`
A Go 







<small>
Note: This repository supersedes the following repos:

\- kkps-d/web-remote-desktop  
\- kkps-d/containerz  
\- kkps-d/game-stream-service  
</small>  