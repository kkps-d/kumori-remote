package main

import (
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	directory := flag.String("directory", "site", "Directory containing the extracted viewer")
	listen := flag.String("listen", "127.0.0.1:5173", "HTTP listen address")
	flag.Parse()
	if flag.NArg() != 0 {
		log.Fatal("Unexpected positional arguments")
	}
	info, err := os.Stat(*directory)
	if err != nil {
		log.Fatal(err)
	}
	if !info.IsDir() {
		log.Fatal("The viewer directory must be a directory")
	}
	server := &http.Server{
		Addr:              *listen,
		Handler:           http.FileServer(http.Dir(*directory)),
		ReadHeaderTimeout: 5 * time.Second,
	}
	fmt.Printf("Serving %s at http://%s\n", *directory, *listen)
	log.Fatal(server.ListenAndServe())
}
