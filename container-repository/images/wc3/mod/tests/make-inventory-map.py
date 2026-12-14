#!/usr/bin/env python3
"""Create a private inventory fixture from an owned Booty Bay map (needs smpq).
No game/map assets are shipped with this script. Never overwrite the source map.
"""

import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile

ADVANCED_FIXTURE = r"""
function WKPosition takes nothing returns nothing
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "HERO POS: " + I2S(R2I(GetUnitX(wkHero))) + "," + I2S(R2I(GetUnitY(wkHero))))
endfunction
function WKRefill takes nothing returns nothing
    local integer i = 0
    call IssueImmediateOrder(wkHero, "stop")
    call SetUnitPosition(wkHero, -8384.0, 1792.0)
    call SetCameraPosition(-8384.0, 1792.0)
    call SetWidgetLife(wkHero, 100.0)
    call UnitResetCooldown(wkHero)
    set wkUses = 0
    set wkChannels = 0
    set wkFinishes = 0
    loop
        exitwhen i == 6
        call RemoveItem(UnitItemInSlot(wkHero, i))
        set i = i + 1
    endloop
    call UnitAddItemToSlotById(wkHero, 'desc', 0)
    call UnitAddItemToSlotById(wkHero, 'stel', 1)
    call UnitAddItemToSlotById(wkHero, 'phea', 2)
    call UnitAddItemToSlotById(wkHero, 'spsh', 3)
    call UnitAddItemToSlotById(wkHero, 'will', 5)
    call ClearTextMessages()
    call ClearSelection()
    call SelectUnit(wkHero, true)
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "SINGLE PLAYER: blink / teleport / heal / passive / empty / illusion. Chat -reset refills.")
endfunction
function WKUsed takes nothing returns nothing
    set wkUses = wkUses + 1
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "ITEM USES: " + I2S(wkUses) + " " + GetItemName(GetManipulatedItem()))
    call TimerStart(CreateTimer(), 0.2, false, function WKPosition)
endfunction
function WKChannel takes nothing returns nothing
    set wkChannels = wkChannels + 1
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "CHANNEL STARTS: " + I2S(wkChannels))
endfunction
function WKFinish takes nothing returns nothing
    set wkFinishes = wkFinishes + 1
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "SPELL FINISHES: " + I2S(wkFinishes))
    call WKPosition()
endfunction
function WKEnd takes nothing returns nothing
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "CAST ENDED; finishes=" + I2S(wkFinishes))
endfunction
function WKSelect takes nothing returns nothing
    call ClearSelection()
    call SelectUnit(wkHero, true)
    call SetCameraPosition(GetUnitX(wkHero), GetUnitY(wkHero))
endfunction
function WKSetup takes nothing returns nothing
    local trigger used = CreateTrigger()
    local trigger channel = CreateTrigger()
    local trigger finish = CreateTrigger()
    local trigger ended = CreateTrigger()
    local trigger reset = CreateTrigger()
    set wkHero = CreateUnit(Player(0), 'Hpal', -8384.0, 1792.0, 0)
    set wkTarget = CreateUnit(Player(0), 'hfoo', -7584.0, 1792.0, 180)
    call PauseUnit(wkTarget, true)
    call WKRefill()
    call TriggerRegisterPlayerUnitEvent(used, Player(0), EVENT_PLAYER_UNIT_USE_ITEM, null)
    call TriggerAddAction(used, function WKUsed)
    call TriggerRegisterPlayerUnitEvent(channel, Player(0), EVENT_PLAYER_UNIT_SPELL_CHANNEL, null)
    call TriggerAddAction(channel, function WKChannel)
    call TriggerRegisterPlayerUnitEvent(finish, Player(0), EVENT_PLAYER_UNIT_SPELL_FINISH, null)
    call TriggerAddAction(finish, function WKFinish)
    call TriggerRegisterPlayerUnitEvent(ended, Player(0), EVENT_PLAYER_UNIT_SPELL_ENDCAST, null)
    call TriggerAddAction(ended, function WKEnd)
    call TriggerRegisterPlayerChatEvent(reset, Player(0), "-reset", true)
    call TriggerAddAction(reset, function WKRefill)
    call TimerStart(CreateTimer(), 1.0, false, function WKSelect)
endfunction
"""


TARGETED_FIXTURE = r"""
function WKRefill takes nothing returns nothing
    local integer i = 0
    call IssueImmediateOrder(wkHero, "stop")
    call SetUnitPosition(wkHero, -8384.0, 1792.0)
    call SetCameraPosition(-8384.0, 1792.0)
    set wkUses = 0
    set wkMoveDone = false
    set wkMoving = false
    loop
        exitwhen i == 6
        call RemoveItem(UnitItemInSlot(wkHero, i))
        call UnitAddItemToSlotById(wkHero, 'will', i)
        set i = i + 1
    endloop
    call ClearTextMessages()
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "TARGET TEST: six Wands of Illusion; -move queues a walk, -reset refills")
endfunction
function WKReset takes nothing returns nothing
    call SetUnitState(wkHero, UNIT_STATE_MANA, 0.0)
    call UnitResetCooldown(wkHero)
    if wkMoving and not wkMoveDone and GetUnitX(wkHero) > -7232.0 then
        set wkMoveDone = true
        call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "MOVE FINISHED")
    endif
endfunction
function WKUsed takes nothing returns nothing
    set wkUses = wkUses + 1
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "TARGET ITEM USES: " + I2S(wkUses))
    if wkMoving then
        if wkMoveDone then
            call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "QUEUE PASS: item used after move finished")
        else
            call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "QUEUE INTERRUPTED: item used before move finished")
        endif
    endif
endfunction
function WKCommand takes nothing returns nothing
    if GetEventPlayerChatString() == "-reset" then
        call WKRefill()
    else
        call IssuePointOrder(wkHero, "move", -7200.0, 1792.0)
        set wkMoveDone = false
        set wkMoving = true
        call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "MOVE STARTED: Shift+binding then click the friendly Footman")
    endif
endfunction
function WKSelect takes nothing returns nothing
    call ClearSelection()
    call SelectUnit(wkHero, true)
    call SetCameraPosition(GetUnitX(wkHero), GetUnitY(wkHero))
endfunction
function WKSetup takes nothing returns nothing
    local trigger t = CreateTrigger()
    local trigger commands = CreateTrigger()
    set wkHero = CreateUnit(Player(0), 'Hpal', -8384.0, 1792.0, 0)
    set wkTarget = CreateUnit(Player(0), 'hfoo', -7984.0, 1792.0, 180)
    call PauseUnit(wkTarget, true)
    call SetUnitAcquireRange(wkHero, 0.0)
    call SetUnitPathing(wkHero, false)
    call SetUnitMoveSpeed(wkHero, 150.0)
    call WKRefill()
    call TriggerRegisterPlayerUnitEvent(t, Player(0), EVENT_PLAYER_UNIT_USE_ITEM, null)
    call TriggerAddAction(t, function WKUsed)
    call TriggerRegisterPlayerChatEvent(commands, Player(0), "-reset", true)
    call TriggerRegisterPlayerChatEvent(commands, Player(0), "-move", true)
    call TriggerAddAction(commands, function WKCommand)
    call TimerStart(CreateTimer(), 0.1, true, function WKReset)
    call TimerStart(CreateTimer(), 1.0, false, function WKSelect)
endfunction
"""


FIXTURE = r"""
function WKReset takes nothing returns nothing
    call SetWidgetLife(wkHero, 100.0)
    call UnitResetCooldown(wkHero)
endfunction
function WKUsed takes nothing returns nothing
    set wkUses = wkUses + 1
    call DisplayTimedTextToPlayer(Player(0), 0, 0, 120.0, "WARKEY ITEM USES: " + I2S(wkUses))
endfunction
function WKSelect takes nothing returns nothing
    call ClearSelection()
    call SelectUnit(wkHero, true)
    call SetCameraPosition(GetUnitX(wkHero), GetUnitY(wkHero))
endfunction
function WKSetup takes nothing returns nothing
    local integer i = 0
    local trigger t = CreateTrigger()
    set wkHero = CreateUnit(Player(0), 'Hpal', -8384.0, 1792.0, 0)
    loop
        exitwhen i == 6
        call UnitAddItemToSlotById(wkHero, 'phea', i)
        set i = i + 1
    endloop
    call TriggerRegisterPlayerUnitEvent(t, Player(0), EVENT_PLAYER_UNIT_USE_ITEM, null)
    call TriggerAddAction(t, function WKUsed)
    call TimerStart(CreateTimer(), 0.5, true, function WKReset)
    call TimerStart(CreateTimer(), 1.0, false, function WKSelect)
endfunction
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--scenario", choices=("instant", "targeted", "advanced"), default="instant"
    )
    args = parser.parse_args()
    source, output = args.source.resolve(), args.output.resolve()
    if source == output or output.exists():
        parser.error("output must be a new file, distinct from the source")
    with tempfile.TemporaryDirectory(prefix="warkey-map-") as directory:
        directory = Path(directory)
        archive = directory / "test.w3m"
        shutil.copyfile(source, archive)
        subprocess.run(
            ["smpq", "-x", str(archive), "war3map.j"], cwd=directory, check=True
        )
        script = directory / "war3map.j"
        text = script.read_text()
        markers = (
            "\nglobals\n",
            "function main takes nothing returns nothing",
            "    call RunInitializationTriggers(  )",
        )
        if any(text.count(marker) != 1 for marker in markers):
            raise SystemExit(
                "unexpected map script; use the owned classic Booty Bay map"
            )
        text = text.replace(
            markers[0],
            "\nglobals\n    unit wkHero = null\n    unit wkTarget = null\n    integer wkUses = 0\n    integer wkChannels = 0\n    integer wkFinishes = 0\n    boolean wkMoveDone = false\n    boolean wkMoving = false\n",
            1,
        )
        text = text.replace(
            markers[1],
            {
                "instant": FIXTURE,
                "targeted": TARGETED_FIXTURE,
                "advanced": ADVANCED_FIXTURE,
            }[args.scenario]
            + "\n"
            + markers[1],
            1,
        )
        text = text.replace(markers[2], "    call WKSetup()", 1)
        script.write_text(text)
        subprocess.run(
            ["smpq", "-a", "-f", str(archive), "war3map.j"], cwd=directory, check=True
        )
        shutil.copyfile(archive, output)
    print(f"Created private test fixture: {output}")


if __name__ == "__main__":
    main()
