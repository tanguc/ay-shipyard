# shared by the stubs: record every call to $STUB_LOG as "name<TAB>args"
stub_log() {
	printf '%s\t%s\n' "$(basename "$0")" "$*" >>"${STUB_LOG:-/dev/null}"
}
