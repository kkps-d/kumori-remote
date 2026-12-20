module github.com/kkps-d/kumori-remote/container-repository

go 1.27.0

require (
	github.com/kkps-d/kumori-remote/control-protocol v0.0.0
	github.com/santhosh-tekuri/jsonschema/v6 v6.0.2
	go.yaml.in/yaml/v3 v3.0.4
	golang.org/x/image v0.48.0
)

require golang.org/x/text v0.44.0 // indirect

replace github.com/kkps-d/kumori-remote/control-protocol => ../control-protocol
