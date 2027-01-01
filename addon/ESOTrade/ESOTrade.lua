-- ============================================================================
-- ESO Trade Addon v1.8.0 (UID observations, expiry & confirmed purchases)
-- Captures 100% real Item ID, Level, Quality, Trait, Guild, Location, and Equipped Gear.
-- ============================================================================

ESOTrade = ESOTrade or {}
ESOTrade.name = "ESOTrade"

-- Default SavedVariables structure with Scanner Character Header & Gear
-- Default SavedVariables structure with Scanner Character Header, Gear & Trait Research
ESOTradeVars = ESOTradeVars or {
    Server = "NA",
    Scans = {},
    Purchases = {},
    PlayerName = "",
    PlayerClass = 1,
    PlayerLevel = 50,
    PlayerAlliance = 1,
    IsMasterCrafter = 0,
    Gear = {},
    TraitResearch = {}
}

-- Dynamically determine player's current City & Zone location from ESO API
local function GetDynamicLocationName()
    local zoneName = GetUnitZone("player")
    if not zoneName or zoneName == "" then
        local zoneIndex = GetUnitZoneIndex("player")
        zoneName = GetZoneNameById(zoneIndex)
    end

    local subzoneName = GetPlayerLocationName()
    
    if subzoneName and subzoneName ~= "" and subzoneName ~= zoneName then
        return subzoneName .. ", " .. zoneName
    elseif zoneName and zoneName ~= "" then
        return zoneName
    else
        return "Tamriel Guild Kiosk"
    end
end

-- Parse raw item ID, Level, Trait from ESO ItemLink. The field after the level is
-- the enchantment ID, not the quality: always take quality from the game API.
local function ParseItemLinkAttributes(itemLink)
    if not itemLink then return 0, 1, 0, "" end
    local linkStyle, linkType, text, itemId, subType, level = ZO_LinkHandler_ParseLink(itemLink)
    
    local parsedId = tonumber(itemId) or 0
    local parsedLevel = tonumber(level) or 1
    local parsedTrait = 0
    local traitName = ""

    if GetItemLinkTraitInfo then
        local traitType, traitDesc = GetItemLinkTraitInfo(itemLink)
        if traitType and traitType > 0 then
            parsedTrait = traitType
            if GetString then
                traitName = GetString("SI_ITEMTRAITTYPE", traitType) or ""
            end
        end
    end

    return parsedId, parsedLevel, parsedTrait, traitName
end

-- Preserve ESO's stable per-listing identity so repeated trading-house response
-- events can be distinguished from genuinely separate identical stacks.
local function NormalizeTradingHouseUid(uid)
    if uid == nil then return "" end

    local normalizedUid
    if Id64ToString then
        normalizedUid = Id64ToString(uid)
    else
        normalizedUid = tostring(uid)
    end

    if not normalizedUid or normalizedUid == "" or normalizedUid == "0" then
        return ""
    end
    return normalizedUid
end

local function CurrentServer()
    return string.find(GetWorldName() or "", "EU") and "EU" or "NA"
end

-- Rebuild an in-memory UID lookup after login or /reloadui. This also compacts
-- repeated UID-bearing entries that may already be present in SavedVariables.
-- Legacy entries without an identity are unsafe to count because the old event
-- handler may have captured the same visible page more than once.
local function RebuildTradingHouseScanIndex()
    local compactedScans = {}
    local positionsByUid = {}
    local discardedLegacyScanCount = 0

    for _, scan in ipairs(ESOTradeVars.Scans or {}) do
        local uid = scan and scan.UID and tostring(scan.UID) or ""
        if uid ~= "" and uid ~= "0" and scan.GuildId and scan.Time then
            local key = (scan.Server or ESOTradeVars.Server or CurrentServer()) .. ":" .. uid
            local existingPosition = positionsByUid[key]
            if existingPosition then
                compactedScans[existingPosition] = scan
            else
                table.insert(compactedScans, scan)
                positionsByUid[key] = #compactedScans
            end
        else
            discardedLegacyScanCount = discardedLegacyScanCount + 1
        end
    end

    ESOTradeVars.Scans = compactedScans
    ESOTrade.scanPositionsByUid = positionsByUid
    return discardedLegacyScanCount
end

-- Store each real guild-trader listing once. A repeated callback or reload can
-- refresh the observation, but cannot create another stack for the same UID.
local function StoreTradingHouseScan(scan)
    ESOTrade.scanPositionsByUid = ESOTrade.scanPositionsByUid or {}

    local uid = scan and scan.UID or ""
    if uid == "" or uid == "0" then
        return nil
    end

    local key = (scan.Server or CurrentServer()) .. ":" .. uid
    local existingPosition = ESOTrade.scanPositionsByUid[key]
    if existingPosition then
        ESOTradeVars.Scans[existingPosition] = scan
        return false
    end

    table.insert(ESOTradeVars.Scans, scan)
    ESOTrade.scanPositionsByUid[key] = #ESOTradeVars.Scans
    return true
end

local function CurrentTraderIdentity()
    local guildId, guildName = GetCurrentTradingHouseGuildDetails()
    if not guildId or guildId <= 0 or not guildName or guildName == "" then return nil end
    return tostring(guildId), guildName
end

-- Official post-hooks only observe player actions; they never initiate a buy.
-- Capture by UID as well as index: AGS purchases use the UID function and may
-- have no valid pendingPurchaseIndex. Uncorrelated purchases fail closed.
local function StagePurchase(uid, purchasePrice)
    ESOTrade.pendingPurchase = nil
    uid = NormalizeTradingHouseUid(uid)
    local guildId = CurrentTraderIdentity()
    if not guildId or not string.match(uid, "^[1-9]%d*$")
        or type(purchasePrice) ~= "number" or purchasePrice <= 0 then return end
    local position = ESOTrade.scanPositionsByUid and ESOTrade.scanPositionsByUid[CurrentServer() .. ":" .. uid]
    local scan = position and ESOTradeVars.Scans[position]
    -- The official UID purchase call itself supplies identity, even when AGS
    -- buys a cached result that was never in our search callback. If a scan is
    -- present, contradictory context remains unsafe and is rejected.
    if scan and (scan.GuildId ~= guildId or scan.Price ~= purchasePrice) then return end
    ESOTrade.pendingPurchase = {
        UID = uid, GuildId = guildId, Server = CurrentServer(), Time = GetTimeStamp()
    }
end

local function ClearPurchaseContext()
    ESOTrade.pendingPurchase = nil
    ESOTrade.inFlightPurchase = nil
    ESOTrade.purchaseAmbiguous = nil
end

local function CaptureConfirmedPurchase(result)
    local purchase = ESOTrade.inFlightPurchase
    local guildId = CurrentTraderIdentity()
    if result == TRADING_HOUSE_RESULT_SUCCESS and not ESOTrade.purchaseAmbiguous
        and purchase and purchase.GuildId == guildId and purchase.Server == CurrentServer()
        and GetTimeStamp() - purchase.Time <= 60 then
        ESOTradeVars.Purchases = ESOTradeVars.Purchases or {}
        local alreadyRecorded = false
        for _, recorded in ipairs(ESOTradeVars.Purchases) do
            if recorded.UID == purchase.UID and recorded.GuildId == purchase.GuildId
                and (recorded.Server or ESOTradeVars.Server) == purchase.Server then
                alreadyRecorded = true
            end
        end
        if not alreadyRecorded then
            table.insert(ESOTradeVars.Purchases, {
                UID = purchase.UID, GuildId = purchase.GuildId, Server = purchase.Server, Time = GetTimeStamp()
            })
        end
        local remainingScans = {}
        for _, scan in ipairs(ESOTradeVars.Scans or {}) do
            if scan.UID ~= purchase.UID or (scan.Server or ESOTradeVars.Server) ~= purchase.Server then
                table.insert(remainingScans, scan)
            end
        end
        ESOTradeVars.Scans = remainingScans
        RebuildTradingHouseScanIndex()
        d("|c00FF00[ESOTrade]|r Confirmed purchase queued for marketplace removal.")
    end
    ClearPurchaseContext()
end

-- Export equipped gear loadout for the active character
local function ExportEquippedGear()
    local gearSlots = {
        EQUIP_SLOT_HEAD,
        EQUIP_SLOT_NECK,
        EQUIP_SLOT_CHEST,
        EQUIP_SLOT_SHOULDERS,
        EQUIP_SLOT_MAIN_HAND,
        EQUIP_SLOT_OFF_HAND,
        EQUIP_SLOT_WAIST,
        EQUIP_SLOT_LEGS,
        EQUIP_SLOT_FEET,
        EQUIP_SLOT_RING1,
        EQUIP_SLOT_RING2,
        EQUIP_SLOT_HAND,
        EQUIP_SLOT_BACKUP_MAIN,
        EQUIP_SLOT_BACKUP_OFF,
    }

    ESOTradeVars.Gear = {}

    for _, slotId in ipairs(gearSlots) do
        if slotId ~= nil then
            local itemLink = GetItemLink(BAG_WORN, slotId)
            if itemLink and itemLink ~= "" then
                local icon, stack, sellPrice, meetsUsageRequirement, locked, equipType, itemStyle, quality = GetItemInfo(BAG_WORN, slotId)
                local itemName = GetItemLinkName(itemLink)
                local itemId, itemLevel, itemTrait, itemTraitName = ParseItemLinkAttributes(itemLink)
                local hasSet, setName, numBonuses, numEquipped, maxEquipped, setId = GetItemLinkSetInfo(itemLink)
                local hasEnchant, enchantHeader, enchantDescription = GetItemLinkEnchantInfo(itemLink)
                local traitType, traitDesc = GetItemLinkTraitInfo(itemLink)
                local traitName = (traitType and traitType > 0) and GetString("SI_ITEMTRAITTYPE", traitType) or itemTraitName
                local armorRating = GetItemLinkArmorRating(itemLink, false) or 0
                local weaponPower = GetItemLinkWeaponPower(itemLink) or 0

                table.insert(ESOTradeVars.Gear, {
                    Slot = slotId,
                    ItemId = itemId,
                    Name = itemName,
                    Link = itemLink,
                    Quality = quality or 1,
                    TraitId = (traitType and traitType > 0) and traitType or itemTrait,
                    TraitName = traitName,
                    TraitDesc = traitDesc or "",
                    SetName = hasSet and setName or "",
                    Enchant = (hasEnchant and enchantDescription ~= "") and enchantDescription or "",
                    Icon = icon or "",
                    Armor = armorRating,
                    Power = weaponPower
                })
            end
        end
    end
end

-- Export character trait research progress across all crafting stations
local function ExportTraitResearch()
    ESOTradeVars.TraitResearch = {}
    local now = GetTimeStamp()

    local craftingTypes = {
        { type = CRAFTING_TYPE_BLACKSMITHING, name = "Blacksmithing" },
        { type = CRAFTING_TYPE_CLOTHIER, name = "Clothier" },
        { type = CRAFTING_TYPE_WOODWORKING, name = "Woodworking" },
        { type = CRAFTING_TYPE_JEWELRYCRAFTING, name = "Jewelry" }
    }

    for _, cInfo in ipairs(craftingTypes) do
        local cType = cInfo.type
        local cName = cInfo.name
        if cType and GetNumSmithingResearchLines then
            local numLines = GetNumSmithingResearchLines(cType) or 0
            for lineIndex = 1, numLines do
                local lineName, icon, numTraits = GetSmithingResearchLineInfo(cType, lineIndex)
                if lineName and lineName ~= "" then
                    local traitsCount = numTraits or 9
                    for traitIndex = 1, traitsCount do
                        local traitType, traitDesc, known = GetSmithingResearchLineTraitInfo(cType, lineIndex, traitIndex)
                        if traitType and traitType > 0 then
                            local timeRemainingSecs, totalTimeSecs = GetSmithingResearchLineTraitTimes(cType, lineIndex, traitIndex)
                            local status = "UNKNOWN"
                            local startedAt = nil
                            local completesAt = nil

                            if known == true then
                                status = "COMPLETED"
                            elseif timeRemainingSecs and timeRemainingSecs > 0 then
                                status = "RESEARCHING"
                                completesAt = now + timeRemainingSecs
                                if totalTimeSecs and totalTimeSecs > 0 then
                                    startedAt = completesAt - totalTimeSecs
                                else
                                    startedAt = now
                                end
                            else
                                status = "UNKNOWN"
                            end

                            local traitName = GetString("SI_ITEMTRAITTYPE", traitType) or ""

                            table.insert(ESOTradeVars.TraitResearch, {
                                CraftingType = cName,
                                EquipmentType = lineName,
                                TraitId = traitType,
                                TraitName = traitName,
                                Status = status,
                                StartedAt = startedAt,
                                CompletesAt = completesAt
                            })
                        end
                    end
                end
            end
        end
    end
end

-- Callback: Fired when Trading House (Guild Trader) search/browse data arrives from ESO server
local function OnTradingHouseResponse(eventCode, responseType, result)
    if responseType == TRADING_HOUSE_RESULT_PURCHASE_PENDING then
        CaptureConfirmedPurchase(result)
        return
    end
    -- Text/name lookup, purchase, post, and listings-management responses can
    -- arrive while the previous search page remains readable. Only consume a
    -- successfully completed search response or that stale page is duplicated.
    if responseType ~= TRADING_HOUSE_RESULT_SEARCH_PENDING or result ~= TRADING_HOUSE_RESULT_SUCCESS then
        return
    end

    local numItemsOnPage, currentPage, hasMorePages = GetTradingHouseSearchResultsInfo()
    if not numItemsOnPage or numItemsOnPage <= 0 then return end

    -- Detect Current Kiosk Guild Name dynamically from ESO API
    local guildId, guildName = GetCurrentTradingHouseGuildDetails()
    if not guildId or guildId <= 0 or not guildName or guildName == "" then return end

    -- Dynamically resolve real Zone & City location from ESO API
    local locationName = GetDynamicLocationName()

    local serverName = GetWorldName() or "NA"
    if string.find(serverName, "EU") then
        serverName = "EU"
    else
        serverName = "NA"
    end

    ESOTradeVars.Server = serverName
    ESOTradeVars.Scans = ESOTradeVars.Scans or {}

    local now = GetTimeStamp()
    local newScanCount = 0
    local refreshedScanCount = 0
    local skippedScanCount = 0

    for i = 1, numItemsOnPage do
        local itemLink = GetTradingHouseSearchResultItemLink(i)
        local icon, name, quality, stackCount, sellerName, timeRemaining, totalPrice, _, uid = GetTradingHouseSearchResultItemInfo(i)
        
        if itemLink and totalPrice and totalPrice > 0 then
            local itemId, itemLevel, itemTrait, traitName = ParseItemLinkAttributes(itemLink)
            
            local scan = {
                UID       = NormalizeTradingHouseUid(uid),
                Server    = serverName,
                GuildId   = tostring(guildId),
                ItemId    = itemId,
                Link      = itemLink,
                Name      = name,
                Price     = totalPrice,
                Qty       = stackCount or 1,
                Level     = itemLevel,
                Quality   = quality or 1,
                Trait     = itemTrait,
                TraitName = traitName,
                Seller    = sellerName or "@Unknown",
                Guild     = guildName,
                Location  = locationName,
                Scanner   = GetUnitName("player") or "Hero",
                Time      = now,
                TimeRemaining = timeRemaining
            }

            local storeResult = StoreTradingHouseScan(scan)
            if storeResult == true then
                newScanCount = newScanCount + 1
            elseif storeResult == false then
                refreshedScanCount = refreshedScanCount + 1
            else
                skippedScanCount = skippedScanCount + 1
            end
        end
    end

    if newScanCount > 0 or refreshedScanCount > 0 then
        d("|c00FF00[ESOTrade]|r Captured " .. (newScanCount + refreshedScanCount) .. " active listings from '" .. guildName .. "' (" .. newScanCount .. " new, " .. refreshedScanCount .. " refreshed).")
    end
    if skippedScanCount > 0 then
        d("|cFFFF00[ESOTrade]|r Skipped " .. skippedScanCount .. " result(s) without a stable listing UID to prevent false stack counts.")
    end
end

-- The account's characters, as listed on the character select screen. The game tells
-- addons about all of them, so each one doesn't have to log in.
local function ExportRoster()
    local world = GetWorldName() or ""
    ESOTradeVars.Account = GetDisplayName() or ""
    ESOTradeVars.CharacterId = GetCurrentCharacterId() or ""
    -- The website covers the live PC servers only.
    ESOTradeVars.Megaserver = string.find(world, "^EU") and "EU" or string.find(world, "^NA") and "NA" or ""
    ESOTradeVars.RosterTime = GetTimeStamp()
    ESOTradeVars.Roster = {}
    for i = 1, GetNumCharacters() do
        local name, _, level, classId, _, alliance, id = GetCharacterInfo(i)
        table.insert(ESOTradeVars.Roster, { Id = tostring(id), Name = name, Level = level, Class = classId, Alliance = alliance })
    end
end

-- Refresh Character Metadata, Equipped Gear & Trait Research
local function RefreshCharacterData()
    local _, _, _, _, isMasterCrafterComplete = GetAchievementInfo(1683)
    ESOTradeVars.PlayerName = GetUnitName("player") or "Hero"
    ESOTradeVars.PlayerClass = GetUnitClassId("player") or 1
    ESOTradeVars.PlayerLevel = GetUnitLevel("player") or 50
    ESOTradeVars.PlayerAlliance = GetUnitAlliance("player") or 1
    ESOTradeVars.IsMasterCrafter = isMasterCrafterComplete and 1 or 0
    ExportRoster()
    ExportEquippedGear()
    ExportTraitResearch()
end

-- Addon Initialization
local function OnAddOnLoaded(eventCode, addOnName)
    if addOnName ~= ESOTrade.name then return end
    EVENT_MANAGER:UnregisterForEvent(ESOTrade.name, EVENT_ADD_ON_LOADED)

    local discardedLegacyScanCount = RebuildTradingHouseScanIndex()
    ESOTradeVars.Purchases = ESOTradeVars.Purchases or {}
    if discardedLegacyScanCount > 0 then
        d("|cFFFF00[ESOTrade]|r Removed " .. discardedLegacyScanCount .. " legacy scan record(s) without complete UID/guild metadata. Revisit the trader to capture clean results.")
    end

    -- Register for Trading House response event
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_TRADING_HOUSE_RESPONSE_RECEIVED, OnTradingHouseResponse)
    SecurePostHook("SetPendingItemPurchase", function(index)
        local _, _, _, _, _, _, price, _, uid = GetTradingHouseSearchResultItemInfo(index)
        StagePurchase(uid, price)
    end)
    SecurePostHook("SetPendingItemPurchaseByItemUniqueId", StagePurchase)
    SecurePostHook("ClearPendingItemPurchase", function() ESOTrade.pendingPurchase = nil end)
    SecurePostHook("ConfirmPendingItemPurchase", function()
        if ESOTrade.inFlightPurchase or ESOTrade.purchaseAmbiguous then
            ESOTrade.inFlightPurchase = nil
            ESOTrade.purchaseAmbiguous = true
        else
            ESOTrade.inFlightPurchase = ESOTrade.pendingPurchase
            if ESOTrade.inFlightPurchase then ESOTrade.inFlightPurchase.Time = GetTimeStamp() end
        end
        ESOTrade.pendingPurchase = nil
    end)
    for _, eventId in ipairs({ EVENT_TRADING_HOUSE_OPERATION_TIME_OUT,
        EVENT_TRADING_HOUSE_RESPONSE_TIMEOUT, EVENT_TRADING_HOUSE_ERROR,
        EVENT_TRADING_HOUSE_SELECTED_GUILD_CHANGED, EVENT_CLOSE_TRADING_HOUSE }) do
        EVENT_MANAGER:RegisterForEvent(ESOTrade.name, eventId, ClearPurchaseContext)
    end

    -- Register Slash Commands (/esotrade, /esotrade clear, /esotrade status, /esotrade gear, /esotrade traits, /esotrade testach <id>)
    SLASH_COMMANDS["/esotrade"] = function(option)
        local rawOption = option or ""
        option = string.lower(rawOption)
        if option == "clear" or option == "reset" then
            local count = #(ESOTradeVars.Scans or {})
            ESOTradeVars.Scans = {}
            ESOTrade.scanPositionsByUid = {}
            d("|c00FF00[ESOTrade]|r Cleared " .. count .. " scanned items from SavedVariables memory.")
        elseif option == "status" then
            local count = #(ESOTradeVars.Scans or {})
            local gearCount = #(ESOTradeVars.Gear or {})
            local traitCount = #(ESOTradeVars.TraitResearch or {})
            d("|c00FF00[ESOTrade Status]|r " .. count .. " store listings, " .. gearCount .. " equipped gear slots, and " .. traitCount .. " trait research nodes queued in SavedVariables memory.")
        elseif option == "gear" or option == "traits" or option == "sync" then
            RefreshCharacterData()
            local gearCount = #(ESOTradeVars.Gear or {})
            local traitCount = #(ESOTradeVars.TraitResearch or {})
            d("|c00FF00[ESOTrade]|r Synced " .. gearCount .. " gear slots and " .. traitCount .. " trait research nodes for '" .. (ESOTradeVars.PlayerName or "Hero") .. "'.")
        elseif string.sub(option, 1, 7) == "testach" then
            local idStr = string.sub(rawOption, 9)
            local achId = tonumber(idStr) or 1683
            local name, _, _, _, isComplete = GetAchievementInfo(achId)
            if name and name ~= "" then
                d("|c00FF00[ESOTrade Test]|r Achievement ID " .. achId .. " ('" .. name .. "') -> Completed: " .. (isComplete and "|c00FF00TRUE [YES]|r" or "|cFF0000FALSE [NO]|r"))
            else
                d("|cFF0000[ESOTrade Test]|r Invalid Achievement ID: " .. tostring(idStr))
            end
        else
            d("|c00FF00[ESOTrade Commands]|r")
            d("  /esotrade status       - Show count of scanned items, gear, and trait research nodes")
            d("  /esotrade sync         - Manually refresh equipped gear and trait research for sync")
            d("  /esotrade clear        - Flush all scanned items from memory")
            d("  /esotrade testach <id> - Test achievement completion by ID (e.g. /esotrade testach 1683)")
        end
    end

    RefreshCharacterData()
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_PLAYER_ACTIVATED, RefreshCharacterData)
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_INVENTORY_SINGLE_SLOT_UPDATE, function(eventCode, bagId, slotId, isNewItem, itemSoundCategory, inventoryUpdateReason, stackCountChange)
        if bagId == BAG_WORN then
            RefreshCharacterData()
        end
    end)
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_ACTION_SLOTS_ACTIVE_HOTBAR_UPDATED, RefreshCharacterData)
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_CRAFTING_STATION_INTERACT, RefreshCharacterData)
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_SMITHING_TRAIT_RESEARCH_COMPLETED, RefreshCharacterData)
    EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_SMITHING_TRAIT_RESEARCH_STARTED, RefreshCharacterData)

    d("|c00FF00[ESOTrade Addon v1.8.0 Loaded]|r Automatic metadata, gear & trait research sync active for character '" .. (ESOTradeVars.PlayerName or "Hero") .. "' on " .. (GetWorldName() or "NA"))
end

EVENT_MANAGER:RegisterForEvent(ESOTrade.name, EVENT_ADD_ON_LOADED, OnAddOnLoaded)
