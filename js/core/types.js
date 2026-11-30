// @ts-check
// ==========================================
// NISHA STORE - SHARED FRONTEND JSDOC DOMAIN TYPES
// Pure type-only module (zero runtime footprint)
// ==========================================

/**
 * @typedef {Object} NishaItem
 * @property {string | number} id
 * @property {string} name
 * @property {string} [brand]
 * @property {string} [category]
 * @property {string} [size]
 * @property {number} price
 * @property {number | null} [old_price]
 * @property {number | null} [min_bargain_price]
 * @property {number | null} [bargainPrice]
 * @property {boolean} [is_bargain]
 * @property {boolean} [is_drop]
 * @property {boolean} [is_returnable]
 * @property {string[] | string} [tags]
 * @property {string} [status]
 * @property {string} [description]
 * @property {string} [measurements]
 * @property {string} [condition]
 * @property {string[]} [images]
 * @property {string[]} [thumbnails]
 * @property {string[]} [thumbhashes]
 * @property {string} [seller_contact]
 * @property {number} [views_count]
 * @property {boolean} [is_top]
 * @property {string | null} [top_until]
 * @property {string} [created_at]
 */

/**
 * @typedef {Object} NishaBargainPayload
 * @property {string | number} [bargainId]
 * @property {string | number} [itemId]
 * @property {string} [itemName]
 * @property {string} [itemImage]
 * @property {number} [originalPrice]
 * @property {number} [acceptedPrice]
 * @property {number} [offeredPrice]
 * @property {string | null} [expiresAt]
 * @property {boolean} [seen_popup]
 */

/**
 * @typedef {Object} NishaSupportReply
 * @property {string | number} [id]
 * @property {string} [client_id]
 * @property {string} [answer_text]
 * @property {boolean} [is_read]
 * @property {string} [created_at]
 */

/**
 * @typedef {Object} NishaNetworkInformation
 * @property {boolean} [saveData]
 * @property {string} [effectiveType]
 * @property {(type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) => void} [addEventListener]
 * @property {boolean} [_hasSaveDataListener]
 */

/**
 * @typedef {Object} NishaCartItem
 * @property {string | number} id
 * @property {string} name
 * @property {number} price
 * @property {number} [originalPrice]
 * @property {number} [bargainPrice]
 * @property {string} [bargainId]
 * @property {string} [size]
 * @property {string} [brand]
 * @property {string} [image]
 * @property {string} [category]
 */

/**
 * @typedef {Object} NishaOrder
 * @property {string | number} id
 * @property {string} [order_number]
 * @property {string} [status]
 * @property {string} [ttn]
 * @property {number} [total]
 * @property {number} [total_price]
 * @property {number} [discount]
 * @property {string} [promo_code]
 * @property {string} [payment_method]
 * @property {string} [city]
 * @property {string} [warehouse]
 * @property {string} [full_name]
 * @property {string} [phone]
 * @property {string} [tg]
 * @property {string} [created_at]
 * @property {string} [updated_at]
 * @property {Array<Record<string, any>> | string} [items]
 */

/**
 * @typedef {Object} NishaUser
 * @property {string} id
 * @property {string} [email]
 * @property {string} [phone]
 * @property {Record<string, any>} [user_metadata]
 */

/**
 * @typedef {Object} NishaUserProfile
 * @property {string} [id]
 * @property {string} [username]
 * @property {string} [email]
 * @property {string} [phone]
 * @property {string} [_verifiedDbPhone]
 * @property {string} [tg]
 * @property {string} [full_name]
 * @property {string} [city]
 * @property {string} [city_ref]
 * @property {string} [warehouse]
 * @property {string} [warehouse_ref]
 * @property {string} [delivery_address]
 * @property {string} [delivery_branch]
 * @property {string} [delivery_city_ref]
 * @property {string} [delivery_branch_ref]
 * @property {Array<string | number>} [viewed_history]
 * @property {string} [lang]
 */

/**
 * @typedef {Object} NishaTrackingDoc
 * @property {string} number
 * @property {number | null} statusCode
 * @property {string} status
 * @property {'pending' | 'created' | 'not_found' | 'in_transit' | 'arrived' | 'delivered' | 'returned'} stage
 * @property {number} progress
 * @property {boolean} isReturning
 * @property {boolean} isFinal
 * @property {boolean} isPostomat
 * @property {string} citySender
 * @property {string} cityRecipient
 * @property {string} scheduledDeliveryDate
 * @property {string} recipientDateTime
 * @property {string} statusUpdatedAt
 * @property {boolean} [stale]
 */

/**
 * @typedef {Object} NishaStoreApi
 * @property {(key: string, fallback?: any) => any} get
 * @property {(key: string, value: any) => void} set
 * @property {(key: string, listener: (val: any, prev: any) => void) => () => void} [subscribe]
 * @property {NishaUser | null} [user]
 * @property {NishaUserProfile | null} [profile]
 */

/**
 * @typedef {Object} NishaSessionStorageApi
 * @property {(key: string, fallback?: any) => any} get
 * @property {(key: string, value: any) => void} set
 * @property {(key: string) => void} remove
 * @property {(key: string, fallback?: any) => any} getJSON
 * @property {(key: string, value: any) => void} setJSON
 */

/**
 * @typedef {Object} NishaStorageApi
 * @property {(key: string, fallback?: any) => any} get
 * @property {(key: string, value: any) => void} set
 * @property {(key: string, fallback?: any) => any} getJSON
 * @property {(key: string, value: any) => void} setJSON
 * @property {(key: string) => void} remove
 * @property {NishaSessionStorageApi} session
 */

/**
 * @typedef {Object} NishaApiClient
 * @property {(endpoint: string, options?: Record<string, any>) => Promise<any>} get
 * @property {(endpoint: string, body?: any, options?: Record<string, any>) => Promise<any>} post
 * @property {(endpoint: string, formData: FormData, options?: Record<string, any>) => Promise<any>} [upload]
 * @property {(endpoint: string, options?: Record<string, any>) => Promise<any>} [request]
 */

/**
 * @typedef {Object} NishaSupabaseSession
 * @property {string} [access_token]
 * @property {string} [refresh_token]
 * @property {number} [expires_at]
 * @property {NishaUser} [user]
 */

/**
 * @typedef {Object} NishaSupabaseAuthApi
 * @property {() => Promise<{ data?: { session?: NishaSupabaseSession | null } }>} getSession
 * @property {() => Promise<{ data?: { session?: NishaSupabaseSession | null } }>} [refreshSession]
 * @property {(attrs: Record<string, any>) => Promise<{ data?: any, error?: any }>} updateUser
 */

/**
 * @typedef {Object} NishaSupabaseClient
 * @property {NishaSupabaseAuthApi} auth
 * @property {(table: string) => any} from
 * @property {(fnName: string, args?: Record<string, any>) => Promise<{ data?: any, error?: any }>} rpc
 * @property {(name: string) => any} channel
 * @property {(channel: any) => any} removeChannel
 * @property {{ from: (bucket: string) => any }} [storage]
 */

export {};
