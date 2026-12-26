import type { Problem } from "@sdi/schema";
import { ONE_SERVER } from "./foundations/found-01-one-server";
import { BIGGER_OR_MORE } from "./foundations/found-02-bigger-or-more";
import { BUSY_IS_SLOW } from "./foundations/found-03-busy-is-slow";
import { ROUND_ROBIN } from "./foundations/found-04-round-robin";
import { DATABASE } from "./foundations/found-05-database";
import { CHEAPER_THAN_REPLICAS } from "./foundations/found-06-cheaper-than-replicas";
import { REFUSED_WHILE_IDLE } from "./foundations/found-07-refused-while-idle";
import { PLAN_FOR_THE_PEAK } from "./foundations/found-08-plan-for-the-peak";
import { THUMBNAILS_ON_TIME } from "./foundations/found-09-thumbnails-on-time";
import { FLASH_SALE } from "./foundations/found-10-flash-sale";
import { WRITES_OUTGROW_ONE_DATABASE } from "./foundations/found-11-writes-outgrow-one-database";
import { MY_CHANGE_DISAPPEARED } from "./foundations/found-12-my-change-disappeared";
import { EVERY_TEN_SECONDS } from "./foundations/found-13-every-ten-seconds";
import { RETRY_RIGHT_AWAY } from "./foundations/found-14-retry-right-away";
import { ONE_HOT_SHARD } from "./foundations/found-15-one-hot-shard";
import { IMAGES_ABROAD } from "./foundations/found-16-images-abroad";
import { SHORT_LINKS } from "./foundations/found-17-short-links";
import { SALE_OPENING } from "./foundations/found-18-sale-opening";
import { BUSY_DOING_NOTHING } from "./foundations/found-19-busy-doing-nothing";
import { GROWING_PHOTO_SITE } from "./foundations/found-20-growing-photo-site";
import { CONTEST_DAY } from "./foundations/found-21-contest-day";
import { FULL_OF_WAITING } from "./foundations/found-22-full-of-waiting";
import { TOO_MANY_HELPERS } from "./foundations/found-23-too-many-helpers";
import { EVERY_ORDER_PAID } from "./foundations/found-24-every-order-paid";
import { BREAKING_NEWS } from "./foundations/found-25-breaking-news";
import { TAKEN_DOWN_BY_AN_EXTRA } from "./foundations/found-26-taken-down-by-an-extra";
import { A_SERVER_DIED_AT_3AM } from "./foundations/found-27-a-server-died-at-3am";
import { TRAFFIC_GROWS_EVERY_MORNING } from "./foundations/found-28-traffic-grows-every-morning";
import { SURVIVE_A_REGION_OUTAGE } from "./foundations/found-29-survive-a-region-outage";
import { USERS_ON_TWO_CONTINENTS } from "./foundations/found-30-users-on-two-continents";
import { WHEN_THE_DATABASE_FAILS } from "./foundations/found-31-when-the-database-fails";
import { REGIONS_OF_DIFFERENT_SIZES } from "./foundations/found-32-regions-of-different-sizes";
import { PAYING_FOR_WHAT_RUNS } from "./foundations/found-33-paying-for-what-runs";
import { PAYMENTS_IN_ORDER } from "./foundations/found-34-payments-in-order";
import { ONE_SLOW_SERVER } from "./foundations/found-35-one-slow-server";
import { A_DATA_CENTER_FAILS } from "./foundations/found-36-a-data-center-fails";
import { CARTS_THAT_SURVIVE } from "./foundations/found-37-carts-that-survive";
import { EVERYONE_WANTS_ONE_PRODUCT } from "./foundations/found-38-everyone-wants-one-product";
import { SEARCH_DURING_THE_IMPORT } from "./foundations/found-39-search-during-the-import";
import { TEN_YEARS_OF_ORDERS } from "./foundations/found-40-ten-years-of-orders";
import { MONTH_END_REPORTS } from "./foundations/found-41-month-end-reports";
import { VOTES_ON_AIR } from "./foundations/found-42-votes-on-air";
import { FRESH_OR_CHEAP } from "./foundations/found-43-fresh-or-cheap";
import { THE_LAST_PAIR } from "./foundations/found-44-the-last-pair";
import { TOLD_MORE_THAN_ONCE } from "./foundations/found-45-told-more-than-once";
import { THREE_DRILLS } from "./foundations/found-46-three-drills";
import { LOST_AT_TWO } from "./foundations/found-47-lost-at-two";
import { CODES_AND_CAMPAIGNS } from "./foundations/found-48-codes-and-campaigns";
import { CARS_ON_THE_MAP } from "./foundations/found-49-cars-on-the-map";
import { UPLOADS_AND_VIEWS } from "./foundations/found-50-uploads-and-views";
import { FILES_THROUGH_THE_FRONT_DOOR } from "./foundations/found-51-files-through-the-front-door";
import { THE_CACHE_CAME_BACK_EMPTY } from "./foundations/found-52-the-cache-came-back-empty";
import { FEEDS_READY_TO_READ } from "./foundations/found-53-feeds-ready-to-read";

export const FOUNDATIONS: Problem[] = [
  ONE_SERVER,
  BIGGER_OR_MORE,
  BUSY_IS_SLOW,
  ROUND_ROBIN,
  DATABASE,
  CHEAPER_THAN_REPLICAS,
  REFUSED_WHILE_IDLE,
  PLAN_FOR_THE_PEAK,
  THUMBNAILS_ON_TIME,
  FLASH_SALE,
  WRITES_OUTGROW_ONE_DATABASE,
  MY_CHANGE_DISAPPEARED,
  EVERY_TEN_SECONDS,
  RETRY_RIGHT_AWAY,
  ONE_HOT_SHARD,
  IMAGES_ABROAD,
  SHORT_LINKS,
  SALE_OPENING,
  BUSY_DOING_NOTHING,
  GROWING_PHOTO_SITE,
  CONTEST_DAY,
  FULL_OF_WAITING,
  TOO_MANY_HELPERS,
  EVERY_ORDER_PAID,
  BREAKING_NEWS,
  TAKEN_DOWN_BY_AN_EXTRA,
  A_SERVER_DIED_AT_3AM,
  TRAFFIC_GROWS_EVERY_MORNING,
  SURVIVE_A_REGION_OUTAGE,
  USERS_ON_TWO_CONTINENTS,
  WHEN_THE_DATABASE_FAILS,
  REGIONS_OF_DIFFERENT_SIZES,
  PAYING_FOR_WHAT_RUNS,
  PAYMENTS_IN_ORDER,
  ONE_SLOW_SERVER,
  A_DATA_CENTER_FAILS,
  CARTS_THAT_SURVIVE,
  EVERYONE_WANTS_ONE_PRODUCT,
  SEARCH_DURING_THE_IMPORT,
  TEN_YEARS_OF_ORDERS,
  MONTH_END_REPORTS,
  VOTES_ON_AIR,
  FRESH_OR_CHEAP,
  THE_LAST_PAIR,
  TOLD_MORE_THAN_ONCE,
  THREE_DRILLS,
  LOST_AT_TWO,
  CODES_AND_CAMPAIGNS,
  CARS_ON_THE_MAP,
  UPLOADS_AND_VIEWS,
  FILES_THROUGH_THE_FRONT_DOOR,
  THE_CACHE_CAME_BACK_EMPTY,
  FEEDS_READY_TO_READ,
];
