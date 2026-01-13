The is this data folder. It holds two spec files OpenAPI 3.1 version from sage intacct. They define the rest api specification.
There are two files
1. general-ledger.openapi.yaml
2. intacct.openapi.yaml
First one is just a subset of the second, as the second file is very large to read all at once.
You can use anyone of them.

I want to build a tool that will help me get all the info related to an api, when i seacrh as define in the spec.
This spec is a bit complex, it involves nested structures and referenced data spread across the spec (for a optimized data storage) and it needs to be property read for consumption.

Lets prepare a plan to disect this infomation
