# Only fixed strings and numeric conversions may reach stdout. -1 means unobserved.
function request() {
    if (label != "")
        printf "attempt=%d %s sent=%.3f header=%.3f done=%.3f\n", attempt, label, sent, header, done
    label = ""
}

function record(    clock, now) {
    if ($1 !~ /^[0-9][0-9]:[0-9][0-9]:[0-9][0-9]\.[0-9]+$/ || $2 !~ /^http\.c:[0-9]+$/)
        return
    split($1, clock, ":")
    now = clock[1] * 3600 + clock[2] * 60 + clock[3]
    if (elapsed < 0)
        start = now
    elapsed = now - start
    if (elapsed < 0)
        elapsed += 86400

    if ($3 == "==" && $4 == "Info:") {
        if ($5 == "Connection" && $(NF - 1) == "left" && $NF == "intact") {
            done = elapsed
            request()
        }
        if ($5 == "Operation" && $6 == "too" && $7 == "slow.") {
            request()
            printf "attempt=%d low_speed=%.3f\n", attempt, elapsed
        }
        if ((tolower($5) == "closing" && $6 == "connection") ||
            (tolower($5) == "shutting" && $6 == "down" && $7 == "connection")) {
            request()
            printf "attempt=%d closing=%.3f\n", attempt, elapsed
        }
        if ($5 == "Trying") {
            request()
            printf "attempt=%d trying=%.3f\n", attempt, elapsed
        }
        if (($5 == "Connected" && $6 == "to") || ($5 == "Established" && $6 == "connection"))
            printf "attempt=%d connected=%.3f\n", attempt, elapsed
        if (($5 == "GnuTLS" && $6 == "priority:") || ($5 == "TLS" && $6 == "handshake,"))
            printf "attempt=%d tls=%.3f\n", attempt, elapsed
        if ($5 == "SSL" && $6 == "connection" && $7 == "using")
            printf "attempt=%d tls_connected=%.3f\n", attempt, elapsed
    }
    if ($3 == "=>" && $4 == "Send" && $5 == "header,")
        request()
    if ($3 == "=>" && $4 == "Send" && $5 == "header:" && $8 ~ /^HTTP\//) {
        if ($6 == "GET" && $7 ~ /\/info\/refs(\?|$)/)
            label = "info/refs"
        else if ($6 == "POST" && $7 ~ /\/git-upload-pack(\?|$)/)
            label = "git-upload-pack"
        sent = elapsed
        header = done = -1
    }
    if (label == "" || $3 != "<=" || $4 != "Recv")
        return
    if ($5 == "header," && header < 0)
        header = elapsed
}

BEGIN {
    for (attempt = 1; attempt <= 2; attempt++) {
        path = prefix attempt ".trace"
        elapsed = -1
        while ((getline < path) > 0)
            record()
        close(path)
        request()
        printf "attempt=%d last=%.3f\n", attempt, elapsed
    }
}
