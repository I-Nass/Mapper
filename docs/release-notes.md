# Mapper release notes

## 0.1.0 - local and private scope

### The switch

Mapper adds one switch for a local or private target: "Allow local and private addresses for this target only".

- The switch is off for each new target. This is the default.
- The switch applies to one target. There is no project-wide or application-wide override.
- The operator must write a reason of 10 characters or more and confirm that they have authorization.
- Mapper records the reason, the time, the policy version and the switch state in the session and in the report.

### The risk

A local host is not the public internet. Results from a local host describe a machine in one network. They do not describe the public internet.

Turn on the switch only when you have written authorization to assess the host.

### What stays blocked

These classes stay blocked in every mode, including with the switch on:

- Cloud metadata addresses.
- Documentation addresses.
- Multicast addresses.
- Reserved addresses.
- The unspecified address.

### What a report shows

A report of a local session shows a banner before the first finding. It lists the switch, the reason, the time, the address classes that Mapper contacted and each blocked address with a reason code.

A report of a public session has no banner.

### Help

The Help tab has the steps to find the switch and an explanation of the chip.
