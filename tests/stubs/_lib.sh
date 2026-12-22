# shared by the stubs: record every call to $STUB_LOG as "name<TAB>args" on one line
stub_log() {
	local args
	args=$(printf '%s' "$*" | tr '\n\t' '  ')
	printf '%s\t%s\n' "$(basename "$0")" "$args" >>"${STUB_LOG:-/dev/null}"
}
