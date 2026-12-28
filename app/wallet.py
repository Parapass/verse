#!/usr/bin/python3
"""Prints the Spicy Lyrics server key that Verse Key Setup saved in KWallet."""
import sys

import dbus

APP, FOLDER, ENTRY = 'Deezer Verse', 'Passwords', 'Deezer Verse - Spicy Lyrics'
try:
    service = dbus.SessionBus().get_object('org.kde.kwalletd6', '/modules/kwalletd6')
    wallet = dbus.Interface(service, 'org.kde.KWallet')
    handle = wallet.open(wallet.localWallet(), dbus.Int64(0), APP, timeout=90)
    if handle >= 0 and wallet.hasEntry(handle, FOLDER, ENTRY, APP):
        sys.stdout.write(str(wallet.readPassword(handle, FOLDER, ENTRY, APP)))
except Exception as error:
    print('KWallet:', type(error).__name__, file=sys.stderr)
    sys.exit(1)
