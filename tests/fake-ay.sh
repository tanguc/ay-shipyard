#!/bin/bash
# stands in for ay in the login tests: logs the call, never signs in to anything
printf 'ay\t%s\tAY_CONFIG=%s\tstdin_tty=%s\n' "$*" "${AY_CONFIG:-}" "$([ -t 0 ] && echo 1 || echo 0)" >>"${STUB_LOG:-/dev/null}"
echo "fake ay: $*"
exit "${FAKE_AY_EXIT:-0}"
